// Copied by mobile/scripts/links.ts from web/src/lib/links.ts. Do not edit by
// hand: change it there and run `bun run links`.

// Links to things in Dispatch inside plain message text. A message carries
// one as a markdown link, `[APP-3 · Fix login](dispatch:task/p-1/t-1)`: the
// address says which one, whatever it is called now, and the words are what it
// was called then. A message box shows the words alone (`unfold`), marks where
// they are, and writes the link back out (`fold`). Pure, so node --test covers it.
// The iPhone app uses a copy: after a change here, `bun run links` in mobile/.

/** One link in a text: its words, where it goes, its place in the text, and
 *  the id it stands for when a swapped id made it (`lib/ids.ts`). */
export type Link = { words: string; href: string; id?: string | undefined; start: number; end: number };

// Words may hold escaped brackets; an address never has a space or a bracket.
const LINK = /\[((?:\\[^\n]|[^[\]\\\n])*)\]\((dispatch:[^\s()]+)(?:\s+"([^"\n]*)")?\)/g;

const unescape = (s: string) => s.replace(/\\([\\`*_[\]<>])/g, '$1');
const escape = (s: string) => s.replace(/[\\`*_[\]<>]/g, (c) => `\\${c}`);

/** Every `dispatch:` link in `text`, in order. */
export function linksIn(text: string): Link[] {
  if (!text.includes('](dispatch:')) return [];
  return [...text.matchAll(LINK)].map((m) => ({
    words: unescape(m[1] ?? ''),
    href: m[2] ?? '',
    id: m[3],
    start: m.index,
    end: m.index + m[0].length,
  }));
}

/** `words` as a link to `href`. */
export const linkTo = (words: string, href: string) => `[${escape(words)}](${href})`;

/** `text` cut into its plain parts and its links. */
export function parts(text: string): (string | Link)[] {
  const out: (string | Link)[] = [];
  let from = 0;
  for (const l of linksIn(text)) {
    if (l.start > from) out.push(text.slice(from, l.start));
    out.push(l);
    from = l.end;
  }
  if (from < text.length) out.push(text.slice(from));
  return out;
}

/** `text` with each link as its words, or as `name` calls it now. */
export const plainLinks = (text: string, name: (l: Link) => string | undefined = () => undefined): string =>
  parts(text)
    .map((p) => (typeof p === 'string' ? p : (name(p) ?? p.words)))
    .join('');

// ------------------------------------------------------- the message box

/** A link in a message box: where its words are. */
export type Mark = { start: number; end: number; href: string };
export type Boxed = { text: string; marks: Mark[] };

/** A message as its box shows it. */
export function unfold(value: string): Boxed {
  let text = '';
  const marks: Mark[] = [];
  for (const p of parts(value)) {
    if (typeof p === 'string') text += p;
    else {
      marks.push({ start: text.length, end: text.length + p.words.length, href: p.href });
      text += p.words;
    }
  }
  return { text, marks };
}

/** The box's words as the message to send. */
export function fold({ text, marks }: Boxed): string {
  let out = '';
  let from = 0;
  for (const m of marks) {
    out += text.slice(from, m.start) + linkTo(text.slice(m.start, m.end), m.href);
    from = m.end;
  }
  return out + text.slice(from);
}

/** The box after its words became `text`, the caret now at `caret`. Links
 *  after the change move with their words; one changed inside is a link no more. */
export function retyped(was: Boxed, text: string, caret = text.length): Boxed {
  const grown = text.length - was.text.length;
  // What follows the caret was there before, so a letter typed twice in a row
  // (`aa`) counts as typed at the caret.
  const tail = Math.min(text.length - caret, was.text.length);
  let after = 0;
  while (after < tail && text[text.length - 1 - after] === was.text[was.text.length - 1 - after]) after++;
  let before = 0;
  const head = Math.min(text.length, was.text.length) - after;
  while (before < head && text[before] === was.text[before]) before++;
  const cut = was.text.length - after;
  const marks = was.marks.flatMap((m) => {
    if (m.end <= before) return [m];
    if (m.start >= cut) return [{ ...m, start: m.start + grown, end: m.end + grown }];
    return [];
  });
  return { text, marks };
}

/** The box with `start` to `end` replaced by `words`, linked to `href` when given. */
export function put(box: Boxed, start: number, end: number, words: string, href?: string): Boxed & { caret: number } {
  const text = box.text.slice(0, start) + words + box.text.slice(end);
  const by = words.length - (end - start);
  const marks = box.marks.flatMap((m) =>
    m.end <= start ? [m] : m.start >= end ? [{ ...m, start: m.start + by, end: m.end + by }] : []
  );
  const caret = start + words.length;
  if (href) marks.push({ start, end: caret, href });
  marks.sort((a, b) => a.start - b.start);
  return { text, marks, caret };
}

/** The box with `start` to `end` replaced by a message, its links kept. */
export function insert(box: Boxed, start: number, end: number, message: string): Boxed & { caret: number } {
  const add = unfold(message);
  const next = put(box, start, end, add.text);
  const marks = [...next.marks, ...add.marks.map((m) => ({ ...m, start: m.start + start, end: m.end + start }))];
  return { ...next, marks: marks.sort((a, b) => a.start - b.start) };
}

/** `text` with each address that Copy link gave (`dispatch://task/p-1/APP-3`)
 *  as a link to that item, when it is here. */
export const linkCopied = (text: string, words: (i: Item) => string, items: () => readonly Item[]): string =>
  text.replace(/dispatch:\/\/task\/([\w-]+)\/([\w-]+)/g, (whole, project: string, id: string) => {
    const i = items().find((x) => x.project === project && (x.key === id || x.href === `dispatch:task/${project}/${id}`));
    return i ? linkTo(words(i), i.href) : whole;
  });

/** The `@…` being typed at `caret`: where it starts and what follows the `@`.
 *  A title has spaces, so the words may too; a link already made is no search. */
export function searchAt({ text, marks }: Boxed, caret: number): { start: number; query: string } | null {
  const m = /(?:^|[\s(])@((?:[^\s@][^\n@]{0,47})?)$/.exec(text.slice(0, caret));
  if (!m) return null;
  const query = m[1] ?? '';
  const start = caret - query.length - 1;
  return marks.some((k) => k.end > start && k.start < caret) ? null : { start, query };
}

// ------------------------------------------------------- what can be linked

export type ItemKind = 'initiative' | 'project' | 'milestone' | 'task';
type TaskLike = { id: string; project: string; key?: string | null; fields: Record<string, unknown> };
type ProjectLike = { id: string; name?: string | null };

/** Something a message can link to. `repo`: a whole Dispatch project, not one on a board. */
export type Item = {
  href: string;
  kind: ItemKind | 'repo';
  title: string;
  key: string | null;
  /** What tells it from another of its name: a milestone's project, and the board. */
  where: string;
  status: string;
  /** The Dispatch project it is in. */
  project: string;
  done: boolean;
  updated: string;
  hay: string;
};

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
export const itemKind = (v: unknown): ItemKind =>
  v === 'initiative' || v === 'project' || v === 'milestone' ? v : 'task';
const DONE = new Set(['done', 'landed', 'completed', 'canceled', 'cancelled', 'dropped', 'duplicate']);

/** Everything on every board, and the boards themselves; archived ones left out. */
export function itemsOf(tasks: readonly TaskLike[], projects: readonly ProjectLike[]): Item[] {
  const board = new Map(projects.map((p) => [p.id, str(p.name)]));
  const titles = new Map<string, string>();
  for (const t of tasks) if (itemKind(t.fields.kind) !== 'task') titles.set(t.id, str(t.fields.title));
  const out: Item[] = projects.flatMap((p) => {
    const title = str(p.name);
    if (!title) return [];
    const hay = `${title} project`.toLowerCase();
    return [{ href: `dispatch:project/${p.id}`, kind: 'repo' as const, title, key: null, where: '', status: '', project: p.id, done: false, updated: '', hay }];
  });
  for (const t of tasks) {
    const title = str(t.fields.title);
    if (!title || t.fields.archivedAt) continue;
    const kind = itemKind(t.fields.kind);
    const above = kind === 'milestone' ? titles.get(str(t.fields.parent)) : undefined;
    const where = [above, board.get(t.project)].filter(Boolean).join(' › ');
    const status = str(t.fields.status);
    out.push({
      href: `dispatch:task/${t.project}/${t.id}`,
      kind,
      title,
      key: t.key ?? null,
      where,
      status,
      project: t.project,
      done: DONE.has(status),
      updated: str(t.fields.updated),
      hay: `${t.key ?? ''} ${title} ${kind} ${where}`.toLowerCase(),
    });
  }
  return out;
}

/** How well `i` answers `q` (lower is better), given every word is in it. */
function rank(i: Item, q: string): number {
  const title = i.title.toLowerCase();
  const key = (i.key ?? '').toLowerCase();
  if (title === q || key === q) return 0;
  if (title.startsWith(q)) return 1;
  if (key.startsWith(q)) return 2;
  if (title.includes(` ${q}`)) return 3;
  return title.includes(q) ? 4 : 5;
}

/** What `query` finds, best first: every word must be in its key, title, kind
 *  or place. Between equals: open first, then what holds the most, then the
 *  board in view, then the newest. With no words, the open ones last changed. */
export function find(items: readonly Item[], query: string, here: string | null = null, limit = 8): Item[] {
  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const size = { repo: 0, initiative: 0, project: 0, milestone: 1, task: 2 };
  return items
    .filter((i) => (words.length === 0 ? !i.done && i.kind !== 'repo' : words.every((w) => i.hay.includes(w))))
    .map((i) => ({ i, r: words.length === 0 ? 0 : rank(i, q) }))
    .sort(
      (a, b) =>
        a.r - b.r ||
        Number(a.i.done) - Number(b.i.done) ||
        (words.length === 0 ? 0 : size[a.i.kind] - size[b.i.kind]) ||
        Number(b.i.project === here) - Number(a.i.project === here) ||
        (a.i.updated < b.i.updated ? 1 : a.i.updated > b.i.updated ? -1 : 0)
    )
    .slice(0, limit)
    .map((x) => x.i);
}
