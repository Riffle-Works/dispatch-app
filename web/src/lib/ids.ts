// Internal ids in an agent's words (`r-8438f9f9`, `t-30046c1c`, `p-939854`,
// `claude-code-214a7d` or its bare `214a7d`) swapped for what a person reads:
// a run or task by its key and title, a project by its name, a session by its
// label. Ids the app does not know stay as written, and so does anything in
// code. A task's key (`APP-3`) links too, and keeps its own words. Pure, so
// node --test covers it.
import { type ItemKind, itemKind, linkTo, plainLinks } from './links.ts';
import { sessionName } from './names.ts';
import type { Part } from './text-links.ts';

export type IdKind = 'task' | 'run' | 'project' | 'session';

/** What an id stands for: its label, and where a click on it goes (`href`,
 *  `dispatch:<kind>/...`). A run carries its task's id, to drop `(t-…)` after it.
 *  `item` and `status`: which of the four on a board it is, and how it stands.
 *  `title`: its whole title; `key`: its key. `also`: the others a key names, when two projects
 *  share a prefix. */
export type Known = {
  kind: IdKind;
  label: string;
  href: string;
  task?: string;
  item?: ItemKind;
  status?: string;
  title?: string;
  key?: string;
  also?: Known[];
};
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

/** `APP-3 · Attach images…`: a task's key and short title, or whichever is
 *  known. A project, initiative or milestone goes by its title. */
export function taskLabel(t: { key?: string | null; fields?: Record<string, unknown> }): string | null {
  const title = typeof t.fields?.title === 'string' ? short(t.fields.title) : null;
  if (title && itemKind(t.fields?.kind) !== 'task') return title;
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
    if (!label) continue;
    const known: Known = {
      kind: 'task',
      label,
      href: `dispatch:task/${t.project}/${t.id}`,
      item: itemKind(t.fields?.kind),
      status: typeof t.fields?.status === 'string' ? t.fields.status : '',
      title: typeof t.fields?.title === 'string' ? t.fields.title.trim() : '',
      key: t.key ?? undefined,
    };
    // The same id on two boards: a link that names its board finds its own.
    const other = out.get(t.id);
    if (other) out.set(other.href, other).set(known.href, known);
    out.set(t.id, known);
    if (t.key) byKey(out, t.key, known);
  }
  // An old key still names a task that moved, unless another has it now.
  for (const t of tasks)
    if (Array.isArray(t.fields?.movedFrom))
      for (const old of t.fields.movedFrom) {
        const now = out.get(t.id);
        if (typeof old === 'string' && now && !out.has(old)) out.set(old, { ...now, label: old });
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

/** `key` names `known`, and whatever it named before. */
function byKey(out: Map<string, Known>, key: string, known: Known) {
  const had = out.get(key);
  out.set(key, { ...known, label: key, also: had ? [...(had.also ?? []), { ...had, also: undefined }] : undefined });
}

const sameKnown = (a: Known | undefined, b: Known): boolean =>
  a !== undefined &&
  a.kind === b.kind &&
  a.label === b.label &&
  a.href === b.href &&
  a.task === b.task &&
  a.item === b.item &&
  a.status === b.status &&
  a.title === b.title &&
  (a.also?.length ?? 0) === (b.also?.length ?? 0) &&
  (b.also ?? []).every((k, i) => sameKnown(a.also?.[i], k));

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
 *  links and autolinks, as [start, end) offsets in order. */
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
  for (const re of [/(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g, /(?:\[(?:\\.|[^[\]\\])*)?\]\([^)\s]*(?:\s+"[^"]*")?\)/g, /<[a-z][\w+.-]*:[^>\s]*>/gi]) {
    for (const m of md.matchAll(re)) {
      const a = m.index ?? 0;
      if (!inFence(a)) ranges.push([a, a + m[0].length]);
    }
  }
  if (ranges.length > fences) ranges.sort((x, y) => x[0] - y[0]);
  return ranges;
}

/** Which one a key means. Two projects can share a prefix: then it is the one
 *  whose title `after` goes on with (`APP-4 Fix login`), and else none, since
 *  a link must never open the wrong one. */
function meant(k: Known | undefined, after: () => string): Known | undefined {
  if (!k?.also) return k;
  const next = after().replace(/^[\s:·"“'()[\]*_-]+/, '').toLowerCase();
  const fits = [k, ...k.also].filter((x) => x.title && next.startsWith(x.title.slice(0, 24).toLowerCase()));
  return fits.length === 1 ? { ...fits[0], also: undefined } : undefined;
}

/** Text with its known ids as links (`{ text: 'APP-3 · Fix it', href, title: id }`),
 *  for a renderer to draw as chips. A run's id followed by its own task's id in
 *  parentheses (`r-1 (t-1)`) says the task once. `after` is what the message
 *  goes on with once `text` ends. */
export function idParts(text: string, lookup: Lookup, after: () => string = () => ''): Part[] {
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
    const k = meant(lookup.get(id), () => text.slice(at + id.length) + after());
    if (k && k.kind === 'run' && inner !== undefined && k.task === inner) {
      swap(k, id, at, at + whole.length);
      continue;
    }
    if (k) swap(k, id, at, at + id.length);
    // The one in parentheses may be an id whether or not the first word was.
    const ik = inner === undefined ? undefined : meant(lookup.get(inner), () => '');
    if (ik) {
      const start = at + id.length + gap.length;
      swap(ik, inner, start, start + inner.length);
    }
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

/** Swaps the known ids outside code in `text`, each for `swap(its link)`. */
function swapIds(text: string, lookup: Lookup, swap: (link: Exclude<Part, string>) => string): string {
  const free = (a: number, b: number) =>
    idParts(text.slice(a, b), lookup)
      .map((p) => (typeof p === 'string' ? p : swap(p)))
      .join('');
  let out = '';
  let from = 0;
  for (const [a, b] of codeRanges(text)) {
    if (a < from) continue;
    out += free(from, a) + text.slice(a, b);
    from = b;
  }
  return out + free(from, text.length);
}

/** Text with each known id as a link (`[APP-3 · Fix it](dispatch:run/r-1 "r-1")`);
 *  the id stays in the link's title. */
export function linkIds(md: string, lookup: Lookup): string {
  if (lookup.size === 0) return md;
  return swapIds(md, lookup, (l) => linkTo(l.text, l.href).replace(/\)$/, ` "${l.title}")`));
}

/** `idParts` for one message: the same function until what its ids say
 *  changes, so a message is not drawn again for another's. */
export function splitter(text: string): (lookup: Lookup) => (part: string, after: () => string) => Part[] {
  const read = textWith(text, linkIds);
  let said: string | undefined;
  let split: (part: string, after: () => string) => Part[] = (part) => [part];
  return (lookup) => {
    const now = read(lookup);
    if (now !== said) {
      said = now;
      split = (part, after) => idParts(part, lookup, after);
    }
    return split;
  };
}

/** What a `dispatch:` link goes to now, by its id: a teammate's board has
 *  another project id for the same task. */
export function knownAt(href: string, lookup: Lookup): Known | undefined {
  const t = targetOf(href);
  if (!t) return undefined;
  const k = lookup.get(href) ?? lookup.get(t.id);
  if (k?.kind !== t.kind) return undefined;
  // An agent may write the key in the id's place: the board says whose it is.
  if (!k.also) return k;
  const board = t.kind === 'task' ? `dispatch:task/${t.project}/` : '';
  return [k, ...k.also].find((x) => x.href.startsWith(board));
}

/** Plain text with each link and known id as its label. */
export function nameIds(text: string, lookup: Lookup): string {
  const said = plainLinks(text, (l) => knownAt(l.href, lookup)?.label);
  return lookup.size === 0 ? said : swapIds(said, lookup, (l) => l.text);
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
