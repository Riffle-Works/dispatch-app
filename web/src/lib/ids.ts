// Internal ids in an agent's words (`r-8438f9f9`, `t-30046c1c`, `p-939854`,
// `claude-code-214a7d` or its bare `214a7d`) swapped for what a person reads:
// a run or task by its key and title, a project by its name, a session by its
// label. Ids the app does not know stay as written, and so does anything in
// code. Pure, so node --test covers it.
import { sessionName } from './names.ts';
import type { Part } from './text-links.ts';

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

/** Text with its known ids as links (`{ text: 'APP-3 · Fix it', href, title: id }`),
 *  for a renderer to draw as chips. A run's id followed by its own task's id in
 *  parentheses (`r-1 (t-1)`) says the task once. */
export function idParts(text: string, lookup: Lookup): Part[] {
  if (lookup.size === 0) return [text];
  const out: Part[] = [];
  let from = 0;
  const swap = (k: Known, id: string, start: number, end: number) => {
    if (start > from) out.push(text.slice(from, start));
    out.push({ text: k.label, href: k.href, title: id });
    from = end;
  };
  for (const m of text.matchAll(/(?<![\w-])([A-Za-z0-9][\w-]*[A-Za-z0-9])(?:(\s*\()([\w-]+)\))?(?![\w-])/g)) {
    const [whole, id, gap, inner] = m;
    const at = m.index;
    const k = lookup.get(id);
    if (k && k.kind === 'run' && inner !== undefined && k.task === inner) {
      swap(k, id, at, at + whole.length);
      continue;
    }
    if (k) swap(k, id, at, at + id.length);
    // The one in parentheses may be an id whether or not the first word was.
    const ik = inner === undefined ? undefined : lookup.get(inner);
    if (ik) {
      const start = at + id.length + gap.length;
      swap(ik, inner, start, start + inner.length);
    }
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

/** Plain text with each known id outside code as its label. */
export function nameIds(text: string, lookup: Lookup): string {
  if (lookup.size === 0) return text;
  const name = (a: number, b: number) =>
    idParts(text.slice(a, b), lookup)
      .map((p) => (typeof p === 'string' ? p : p.text))
      .join('');
  let out = '';
  let from = 0;
  for (const [a, b] of codeRanges(text)) {
    if (a < from) continue;
    out += name(from, a) + text.slice(a, b);
    from = b;
  }
  return out + name(from, text.length);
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
