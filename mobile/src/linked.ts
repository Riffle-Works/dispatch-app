import type { Task } from './core';
import {
  type Boxed,
  type Item,
  itemsOf,
  parts,
  put,
  retyped,
} from './links.gen';
import type { ProjectTasks } from './tasks';

// What a message's links stand for on the phone: which item each one is,
// what it is called now, and the screen a tap opens. No React here;
// src/linkText.tsx draws it.

/** What a message can link to, by its address, its id and its key. */
export interface Linkable {
  items: readonly Item[];
  byHref: ReadonlyMap<string, Item>;
  /** An id finds its item under another Mac's project id. */
  byId: ReadonlyMap<string, Item>;
  /** Null when two projects share the key: a tap must never open the wrong one. */
  byKey: ReadonlyMap<string, Item | null>;
}

/** One task as an item, archived or not: what a link to it stands for. */
export const itemOf = (task: Task): Item | null =>
  itemsOf([{ ...task, fields: { ...task.fields, archivedAt: null } }], [])[0] ??
  null;

const idOf = (href: string): string => href.slice(href.lastIndexOf('/') + 1);

export function linkable(lists: readonly ProjectTasks[]): Linkable {
  const items = itemsOf(
    lists.flatMap((l) => l.tasks),
    lists.map((l) => l.project)
  );
  const byHref = new Map(items.map((i) => [i.href, i]));
  const byId = new Map(items.map((i) => [idOf(i.href), i]));
  const byKey = new Map<string, Item | null>();
  for (const i of items)
    if (i.key !== null) byKey.set(i.key, byKey.has(i.key) ? null : i);
  // An old key still names a task that moved, unless another has it now.
  for (const task of lists.flatMap((l) => l.tasks)) {
    const moved = task.fields.movedFrom;
    const now = byHref.get(`dispatch:task/${task.project}/${task.id}`);
    if (!Array.isArray(moved) || now === undefined) continue;
    for (const old of moved)
      if (typeof old === 'string' && !byKey.has(old)) byKey.set(old, now);
  }
  return { items, byHref, byId, byKey };
}

/** Longest title a link shows in a sentence, as on the Mac. */
const TITLE_MAX = 32;

/** What a link to `item` says: a task's key and short title, else its title. */
export function wordsOf(item: Pick<Item, 'key' | 'title'>): string {
  const title =
    item.title.length <= TITLE_MAX
      ? item.title
      : `${item.title.slice(0, TITLE_MAX - 1).trimEnd()}…`;
  return item.key === null ? title : `${item.key} · ${title}`;
}

/** Where a `dispatch:` address points; null for what the phone cannot open. */
export type Target =
  | { kind: 'task'; project: string; id: string }
  | { kind: 'project'; id: string }
  | { kind: 'run'; id: string };

export function targetOf(href: string): Target | null {
  const [, kind, rest = ''] = /^dispatch:(task|project|run)\/(.+)$/.exec(href) ?? [];
  const [one = '', two, ...more] = rest.split('/');
  if (kind === 'task')
    return one !== '' && two !== undefined && two !== '' && more.length === 0
      ? { kind, project: one, id: two }
      : null;
  if (kind !== 'project' && kind !== 'run') return null;
  return two === undefined && one !== '' ? { kind, id: one } : null;
}

/** The screen that shows `target`; `kind` is a board item's own. */
export function routeOf(target: Target, kind: Item['kind'] = 'task') {
  if (target.kind === 'run')
    return { pathname: '/run/[id]' as const, params: { id: target.id } };
  if (target.kind === 'project')
    return { pathname: '/board' as const, params: { project: target.id } };
  const params = { project: target.project, id: target.id };
  return kind === 'milestone'
    ? { pathname: '/milestone/[id]' as const, params }
    : { pathname: '/task/[id]' as const, params };
}

/** One piece of a message: plain text, or a link and the item it is. */
export type Piece =
  | string
  | { words: string; href: string; item: Item | undefined };

const KEY = /(?<![\w-])[A-Z][A-Z0-9]*-\d+(?![\w-])/g;

/** `text` cut at its links. A task's key alone is one too. */
export function pieces(text: string, known: Linkable): Piece[] {
  return parts(text).flatMap((part): Piece[] => {
    if (typeof part !== 'string') {
      const item = known.byHref.get(part.href) ?? known.byId.get(idOf(part.href));
      return [
        {
          words: item === undefined ? part.words : wordsOf(item),
          href: item?.href ?? part.href,
          item,
        },
      ];
    }
    const out: Piece[] = [];
    let from = 0;
    for (const m of part.matchAll(KEY)) {
      const item = known.byKey.get(m[0]);
      if (item === undefined || item === null) continue;
      if (m.index > from) out.push(part.slice(from, m.index));
      out.push({ words: m[0], href: item.href, item });
      from = m.index + m[0].length;
    }
    if (from < part.length) out.push(part.slice(from));
    return out;
  });
}

/** The box after its text became `text`, its caret having been at `caret`,
 *  and where the caret is now. A backspace right after a link takes all of it. */
export function typed(
  was: Boxed,
  text: string,
  caret: number
): Boxed & { caret: number } {
  const grown = text.length - was.text.length;
  let now = caret + grown;
  // The keyboard may have changed a word elsewhere: then the caret is where
  // what follows is still as it was.
  if (now < 0 || text.slice(now) !== was.text.slice(caret)) {
    let same = 0;
    const most = Math.min(text.length, was.text.length);
    while (same < most && text.at(-1 - same) === was.text.at(-1 - same)) same++;
    now = text.length - same;
  }
  const link =
    grown === -1 ? was.marks.find((m) => m.end === now + 1) : undefined;
  if (link !== undefined) return put(was, link.start, link.end, '');
  return { ...retyped(was, text, now), caret: now };
}
