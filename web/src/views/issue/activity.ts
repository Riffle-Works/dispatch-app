// The issue page's activity feed, as pure data: the task's field history
// (`task.history`) merged with its comment threads (`comment.list`), oldest
// first, as Linear shows it. No imports, so `node --test` runs it bare
// (activity.test.mjs).
//
// What it does to the raw history:
// - drops fields that are noise (`updated`, bookkeeping) and changes that
//   change nothing;
// - folds a run of edits to the same field by the same person (within
//   `FOLD_MS`) into one line, from the first value to the last, so typing a
//   title three times reads as one rename;
// - keeps the legacy flat comments (`task.comment` records) as their own
//   items, since they are not in `comment.list`;
// - orders everything by time, a history line before a comment at the same
//   millisecond, and by seq within the history.

export interface Change {
  seq: number;
  atMs: number;
  actor: string;
  task: string;
  what: string;
  field?: string | null;
  old?: unknown;
  new?: unknown;
  record?: { seq: number; kind: string; entry: unknown; actor: string; atMs: number } | null;
}

export interface Comment {
  id: string;
  task: string;
  body: string;
  author: string;
  replyTo?: string | null;
  edited?: boolean;
  deleted?: boolean;
  resolved?: boolean;
  createdMs: number;
  updatedMs: number;
}

export interface Thread {
  root: Comment;
  replies: Comment[];
}

export type ActivityItem =
  | { type: 'event'; key: string; atMs: number; actor: string; seq: number; change: Change; first: Change }
  | { type: 'record'; key: string; atMs: number; actor: string; seq: number; kind: string; text: string }
  | { type: 'thread'; key: string; atMs: number; actor: string; thread: Thread };

/** Edits to one field by one person this close together read as one. */
export const FOLD_MS = 5 * 60_000;

/** Fields whose changes never show. */
const QUIET = new Set(['updated', 'created', 'creator', 'number', 'key', 'records', 'cid']);

/** Whether two field values are the same (arrays as sets, order ignored). */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  const empty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
  if (empty(a) && empty(b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    const key = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
    const x = new Set(a.map(key));
    return x.size === new Set(b.map(key)).size && b.every((v) => x.has(key(v)));
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

/** A record's entry as text: a string, `{text}`, `{body}`, or its JSON. */
export function entryText(e: unknown): string {
  if (typeof e === 'string') return e;
  const o = e as { text?: unknown; body?: unknown } | null;
  if (typeof o?.text === 'string') return o.text;
  if (typeof o?.body === 'string') return o.body;
  return JSON.stringify(e);
}

/** The history lines worth showing, folded. Input in log order. */
export function foldHistory(changes: readonly Change[], foldMs = FOLD_MS): (ActivityItem & { type: 'event' | 'record' })[] {
  const out: (ActivityItem & { type: 'event' | 'record' })[] = [];
  // The open fold per `actor|field`: where its line is in `out`.
  const open = new Map<string, number>();
  const sorted = [...changes].sort((a, b) => a.seq - b.seq);
  for (const c of sorted) {
    if (c.what === 'record') {
      const r = c.record;
      if (!r) continue;
      out.push({
        type: 'record',
        key: `r${c.seq}`,
        atMs: c.atMs,
        actor: r.actor || c.actor,
        seq: c.seq,
        kind: r.kind,
        text: entryText(r.entry),
      });
      continue;
    }
    if (c.what === 'set') {
      const f = c.field ?? '';
      if (!f || QUIET.has(f)) continue;
      const k = `${c.actor}|${f}`;
      const at = open.get(k);
      const prev = at === undefined ? undefined : out[at];
      if (prev && prev.type === 'event' && c.atMs - prev.atMs <= foldMs) {
        // Same person, same field, soon after: extend the earlier line.
        out[at!] = { ...prev, atMs: c.atMs, seq: c.seq, change: { ...c, old: prev.first.old } };
        continue;
      }
      open.set(k, out.length);
      out.push({ type: 'event', key: `e${c.seq}-${f}`, atMs: c.atMs, actor: c.actor, seq: c.seq, change: c, first: c });
      continue;
    }
    // created, removed, restored, anything newer: one line each; they end folds.
    open.clear();
    out.push({ type: 'event', key: `e${c.seq}-${c.what}`, atMs: c.atMs, actor: c.actor, seq: c.seq, change: c, first: c });
  }
  // A fold that went back to where it started changed nothing.
  return out.filter((i) => i.type !== 'event' || i.change.what !== 'set' || !same(i.change.old, i.change.new));
}

/** History and threads as one feed, oldest first. */
export function mergeActivity(changes: readonly Change[], threads: readonly Thread[], foldMs = FOLD_MS): ActivityItem[] {
  const items: ActivityItem[] = [
    ...foldHistory(changes, foldMs),
    ...threads.map(
      (t): ActivityItem => ({
        type: 'thread',
        key: `c${t.root.id}`,
        atMs: t.root.createdMs,
        actor: t.root.author,
        thread: { root: t.root, replies: [...t.replies].sort((a, b) => a.createdMs - b.createdMs) },
      })
    ),
  ];
  const rank = (i: ActivityItem) => (i.type === 'thread' ? 1 : 0);
  const seq = (i: ActivityItem) => (i.type === 'thread' ? 0 : i.seq);
  return items.sort((a, b) => a.atMs - b.atMs || rank(a) - rank(b) || seq(a) - seq(b));
}

// ---------------------------------------------------------------- words

/** How a history line reads: `verb` then optional values, for the view to style. */
export interface Phrase {
  verb: string;
  from?: string;
  to?: string;
}

export interface Names {
  status?: (s: string) => string;
  priority?: (p: string) => string;
  person?: (a: string) => string;
  task?: (id: string) => string;
  project?: (id: string) => string;
}

const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === null || v === undefined || v === '' ? [] : [v]);
const str = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v));
const itemName = (v: unknown) => {
  const o = v as { title?: string; name?: string; url?: string } | null;
  return typeof v === 'string' ? v : o?.title || o?.name || o?.url || JSON.stringify(v);
};
const itemKey = (v: unknown) => {
  const o = v as { name?: string; url?: string } | null;
  return typeof v === 'string' ? v : o?.name || o?.url || JSON.stringify(v);
};

/** What was added to and removed from a list field. */
export function diffList(old: unknown, now: unknown) {
  const a = asList(old);
  const b = asList(now);
  const had = new Set(a.map(itemKey));
  const has = new Set(b.map(itemKey));
  return { added: b.filter((v) => !had.has(itemKey(v))), removed: a.filter((v) => !has.has(itemKey(v))) };
}

const join = (xs: string[]) => xs.join(', ');

/** One history change as words. */
export function phrase(c: Change, n: Names = {}): Phrase {
  const status = n.status ?? ((s) => s);
  const priority = n.priority ?? ((s) => s);
  const person = n.person ?? ((s) => s);
  const task = n.task ?? ((s) => s);
  switch (c.what) {
    case 'created':
      return { verb: 'created the task' };
    case 'removed':
      return { verb: 'deleted the task' };
    case 'restored':
      return { verb: 'restored the task' };
    case 'set':
      break;
    default:
      return { verb: c.what };
  }
  const f = c.field ?? '';
  const { old, new: now } = c;
  // The core writes `none` for an unset assignee or priority.
  const empty = (v: unknown) => asList(v).length === 0 || v === 'none';
  const listWords = (noun: string, name: (v: unknown) => string, verbs = ['added', 'removed']): Phrase => {
    const d = diffList(old, now);
    const parts: string[] = [];
    if (d.added.length) parts.push(`${verbs[0]} ${noun} ${join(d.added.map(name))}`);
    if (d.removed.length) parts.push(`${verbs[1]} ${noun} ${join(d.removed.map(name))}`);
    return { verb: parts.join(' and ') || `changed ${noun}` };
  };
  switch (f) {
    case 'status':
      return { verb: 'changed status', from: status(str(old)), to: status(str(now)) };
    case 'priority':
      return empty(now) || now === 'none'
        ? { verb: 'removed priority' }
        : { verb: 'set priority to', to: priority(str(now)) };
    case 'assignee':
      return empty(now)
        ? { verb: 'unassigned', to: person(str(old)) }
        : { verb: 'assigned', to: person(str(now)) };
    case 'title':
      return { verb: 'renamed the task', from: str(old), to: str(now) };
    case 'body':
      return { verb: empty(old) ? 'added a description' : 'updated the description' };
    case 'labels':
      return listWords('label', itemName);
    case 'blockedBy':
      return listWords('blocked by', (v) => task(str(v)), ['marked as', 'removed']);
    case 'relatedTo':
      return listWords('related to', (v) => task(str(v)), ['marked as', 'removed']);
    case 'attachments':
      return listWords('attachment', itemName);
    case 'links':
      return listWords('link', itemName);
    case 'duplicateOf':
      return empty(now) ? { verb: 'removed duplicate mark' } : { verb: 'marked as duplicate of', to: task(str(now)) };
    case 'parent':
      return empty(now)
        ? { verb: 'removed parent', from: task(str(old)) }
        : { verb: 'set parent to', to: task(str(now)) };
    case 'estimate':
      return empty(now) ? { verb: 'removed estimate' } : { verb: 'set estimate to', to: `${str(now)} pts` };
    case 'dueDate':
      return empty(now) ? { verb: 'removed due date' } : { verb: 'set due date to', to: str(now) };
    case 'milestone':
      return empty(now) ? { verb: 'removed from milestone' } : { verb: 'moved to milestone', to: task(str(now)) };
    case 'cycle':
      return empty(now) ? { verb: 'removed from cycle' } : { verb: 'moved to cycle', to: str(now) };
    case 'project':
      return { verb: 'moved to project', to: (n.project ?? ((s) => s))(str(now)) };
    default:
      return empty(now) ? { verb: `cleared ${f}` } : { verb: `set ${f} to`, to: str(now) };
  }
}

// ---------------------------------------------------------------- mentions

/** The `@word` being typed at `caret`, if any: where it starts and what follows the `@`. */
export function mentionAt(text: string, caret: number): { start: number; query: string } | null {
  const before = text.slice(0, caret);
  const m = /(^|[\s(])@([\w.:-]*)$/.exec(before);
  if (!m) return null;
  return { start: caret - m[2].length - 1, query: m[2] };
}

/** Puts `@handle ` in place of the `@query` at `start`; answers the new text and caret. */
export function insertMention(text: string, start: number, caret: number, handle: string) {
  const ins = `@${handle} `;
  const next = text.slice(0, start) + ins + text.slice(caret).replace(/^\s+/, '');
  return { text: next, caret: start + ins.length };
}

/**
 * `@handle`s outside code, as Markdown links to `mention:handle`, so the
 * renderer can show them as chips. Code spans, fences and links to things in
 * Dispatch are left alone.
 */
export function linkMentions(md: string): string {
  return md
    .split(/(```[\s\S]*?```|`[^`\n]*`|\[(?:\\.|[^[\]\\\n])*\]\(dispatch:[^\s)]*\))/g)
    .map((part, i) =>
      i % 2 === 1 ? part : part.replace(/(^|[\s(])@([A-Za-z][\w.-]*[\w])/g, (_, pre, h) => `${pre}[@${h}](mention:${h})`)
    )
    .join('');
}

/** Short codes a teammate's client may have sent, as the emoji they mean. */
const CODES: Record<string, string> = {
  ':+1:': '👍',
  ':thumbsup:': '👍',
  ':-1:': '👎',
  ':thumbsdown:': '👎',
  ':heart:': '❤️',
  ':tada:': '🎉',
  ':smile:': '😄',
  ':confused:': '😕',
  ':eyes:': '👀',
  ':rocket:': '🚀',
};
/** Own keys only: a reaction named `constructor` must not reach `Object.prototype`. */
export const emojiOf = (key: string): string => (Object.hasOwn(CODES, key) ? CODES[key] : String(key));

/** `human:wyat` → `wyat`. */
export const handleOf = (address: string) => address.replace(/^(human|agent):/, '');
