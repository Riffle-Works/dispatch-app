// Internal ids in an agent's words (`r-8438f9f9`, `t-30046c1c`, `p-939854`,
// `claude-code-214a7d` or its bare `214a7d`) swapped for what a person reads:
// a run or task by its key and title, a project by its name, a session by its
// label. Ids the app does not know stay as written, and so does anything in
// code. Pure, so node --test covers it.
import { sessionName } from './names.ts';

export type IdKind = 'task' | 'run' | 'project' | 'session';

/** What an id stands for: its label, and where a click on it goes (`href`,
 *  `dispatch:<kind>/...`). A run carries its task's id, to drop `(t-…)` after it. */
export type Known = { kind: IdKind; label: string; href: string; task?: string };
export type Lookup = ReadonlyMap<string, Known>;

type Lists = {
  tasks: { id: string; project: string; key?: string | null; fields?: Record<string, unknown> }[];
  runs: { id: string; project: string; task: string }[];
  projects: { id: string; name?: string | null }[];
  sessions: {
    id: string;
    client?: string | null;
    label?: string | null;
    cwd?: string | null;
    purpose?: string | null;
    task?: string | null;
    status?: { message?: string | null } | null;
  }[];
};

/** A title cut to `n` characters, with an ellipsis when cut. */
export function short(title: string, n = 32): string {
  const t = title.trim();
  return t.length <= n ? t : `${t.slice(0, n - 1).trimEnd()}…`;
}

/** `APP-3 · Attach images…`: a task's key and short title, or whichever is known. */
function taskLabel(t: Lists['tasks'][number]): string | null {
  const title = typeof t.fields?.title === 'string' ? short(t.fields.title) : null;
  return [t.key, title].filter((x) => x && String(x).trim() !== '').join(' · ') || null;
}

/** Every id the lists know, by id. A session's bare hex suffix (`214a7d` of
 *  `claude-code-214a7d`) maps too, unless two sessions share it. */
export function lookupOf({ tasks, runs, projects, sessions }: Lists): Map<string, Known> {
  const out = new Map<string, Known>();
  const taskById = new Map<string, Lists['tasks'][number]>();
  for (const t of tasks) {
    taskById.set(t.id, t);
    const label = taskLabel(t);
    if (label) out.set(t.id, { kind: 'task', label, href: `dispatch:task/${t.project}/${t.id}` });
  }
  const projectName = new Map<string, string>();
  for (const p of projects) {
    if (!p.name) continue;
    projectName.set(p.id, p.name);
    out.set(p.id, { kind: 'project', label: p.name, href: `dispatch:project/${p.id}` });
  }
  for (const r of runs) {
    const t = taskById.get(r.task);
    const label = t && taskLabel(t);
    if (label) out.set(r.id, { kind: 'run', label, href: `dispatch:run/${r.id}`, task: r.task });
  }
  const suffixes = new Map<string, Known | null>();
  for (const s of sessions) {
    const t = s.task ? taskById.get(s.task) : undefined;
    const label = sessionName(s, { task: t ? taskLabel(t) : null });
    const known: Known = { kind: 'session', label, href: `dispatch:session/${s.id}` };
    out.set(s.id, known);
    const hex = /(?:^|-)([0-9a-f]{6,})$/.exec(s.id)?.[1];
    if (hex && hex !== s.id) suffixes.set(hex, suffixes.has(hex) ? null : known);
  }
  for (const [hex, known] of suffixes) if (known && !out.has(hex)) out.set(hex, known);
  return out;
}

const sameKnown = (a: Known | undefined, b: Known) =>
  a !== undefined && a.kind === b.kind && a.label === b.label && a.href === b.href && a.task === b.task;

/** `lookupOf`, built once per change of the lists however many texts ask, and
 *  the same Map as before while no id's name or place changed (a run's turn
 *  count moves its list on every report, and says nothing new here). */
export function sharedLookup(): (lists: Lists) => Lookup {
  let of: Lists | null = null;
  let last: Map<string, Known> = new Map();
  return (l) => {
    if (of && of.tasks === l.tasks && of.runs === l.runs && of.projects === l.projects && of.sessions === l.sessions)
      return last;
    of = l;
    const next = lookupOf(l);
    let same = next.size === last.size;
    if (same) for (const [id, k] of next) if (!(same = sameKnown(last.get(id), k))) break;
    if (!same) last = next;
    return last;
  };
}

/** `swap(text, lookup)`, redone only when the lookup is another one. */
export function textWith(text: string, swap: (text: string, lookup: Lookup) => string): (lookup: Lookup) => string {
  let from: Lookup | null = null;
  let out = '';
  return (lookup) => {
    if (lookup !== from) {
      out = swap(text, lookup);
      from = lookup;
    }
    return out;
  };
}

/** The parts of markdown no id is swapped in: fenced code blocks, inline code,
 *  link destinations and autolinks, as [start, end) offsets in order. */
export function codeRanges(md: string): [number, number][] {
  const ranges: [number, number][] = [];
  // Fenced blocks, line by line: from an opening fence to its closing one (or the end).
  let at = 0;
  let open: { at: number; fence: string } | null = null;
  for (const line of md.split('\n')) {
    const end = at + line.length + 1;
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (open) {
      if (fence && fence[0] === open.fence[0] && fence.length >= open.fence.length) {
        ranges.push([open.at, Math.min(end, md.length)]);
        open = null;
      }
    } else if (fence) open = { at, fence };
    at = end;
  }
  if (open) ranges.push([open.at, md.length]);
  const inFence = (i: number) => ranges.some(([a, b]) => i >= a && i < b);
  const fences = ranges.length;
  for (const re of [/(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, /\]\([^)\s]*(?:\s+"[^"]*")?\)/g, /<[a-z][\w+.-]*:[^>\s]*>/gi]) {
    for (const m of md.matchAll(re)) {
      const a = m.index ?? 0;
      if (!inFence(a)) ranges.push([a, a + m[0].length]);
    }
  }
  if (ranges.length > fences) ranges.sort((x, y) => x[0] - y[0]);
  return ranges;
}

/** Swaps known ids outside code for `swap(known, id)`. A run's id followed by
 *  its own task's id in parentheses (`r-1 (t-1)`) says the task once. */
function swapIds(text: string, lookup: Lookup, swap: (k: Known, id: string) => string): string {
  const ranges = codeRanges(text);
  let out = '';
  let from = 0;
  const free = (a: number, b: number) => {
    const part = text.slice(a, b);
    return part.replace(
      /(?<![\w-])([A-Za-z0-9][\w-]*[A-Za-z0-9])(?:(\s*\()([\w-]+)\))?(?![\w-])/g,
      (whole, id: string, gap: string | undefined, inner: string | undefined) => {
        const k = lookup.get(id);
        if (!k) {
          if (!gap || inner === undefined) return whole;
          // The first word was no id; the one in parentheses may be.
          const ik = lookup.get(inner);
          return ik ? `${id}${gap}${swap(ik, inner)})` : whole;
        }
        if (gap && inner !== undefined) {
          if (k.kind === 'run' && k.task === inner) return swap(k, id);
          const ik = lookup.get(inner);
          return `${swap(k, id)}${gap}${ik ? swap(ik, inner) : inner})`;
        }
        return swap(k, id);
      }
    );
  };
  for (const [a, b] of ranges) {
    if (a < from) continue;
    out += free(from, a) + text.slice(a, b);
    from = b;
  }
  return out + free(from, text.length);
}

/** Text that reads literally in markdown link text. */
const escapeMd = (s: string) => s.replace(/[\\`*_[\]<>]/g, (c) => `\\${c}`);

/** Markdown with each known id as a link (`[APP-3 · Fix it](dispatch:run/r-1 "r-1")`),
 *  for a renderer to draw as a chip; the id stays in the link's title. */
export function linkIds(md: string, lookup: Lookup): string {
  if (lookup.size === 0) return md;
  return swapIds(md, lookup, (k, id) => `[${escapeMd(k.label)}](${k.href} "${id}")`);
}

/** Plain text with each known id as its label. */
export function nameIds(text: string, lookup: Lookup): string {
  if (lookup.size === 0) return text;
  return swapIds(text, lookup, (k) => k.label);
}

/** Where a `dispatch:` link goes, or null for any other link. */
export function targetOf(href: string | undefined | null):
  | { kind: 'task'; project: string; id: string }
  | { kind: 'run' | 'project' | 'session'; id: string }
  | null {
  const m = /^dispatch:(task|run|project|session)\/(.+)$/.exec(href ?? '');
  if (!m) return null;
  if (m[1] === 'task') {
    const [project, id] = m[2].split('/');
    return project && id ? { kind: 'task', project, id } : null;
  }
  return { kind: m[1] as 'run' | 'project' | 'session', id: m[2] };
}
