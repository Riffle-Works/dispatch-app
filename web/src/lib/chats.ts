// Claude Code sessions, as the import lists and the Sessions list show them:
// whose folder each is, and what picking a few of them means. Pure, so
// `node --test` covers it.

export type Chat = {
  id: string;
  title: string;
  folder?: string | null;
  updatedAtMs: number;
  snippet?: string | null;
  imported?: boolean;
};
export type HasPath = { id: string; name?: string | null; path?: string | null };

export type Place = { key: string; name: string };

/** Where a session belongs: the project its folder is in, else the folder it
 *  was started in. Claude Code's own worktrees count as their repository. */
export function placeOf(folder: string | null | undefined, projects: HasPath[]): Place {
  if (!folder) return { key: '', name: 'No folder' };
  let best: HasPath | null = null;
  for (const p of projects) {
    if (!p.path) continue;
    const path = p.path.replace(/[\\/]+$/, '');
    if ((folder === path || /[\\/]/.test(folder.startsWith(path) ? folder.charAt(path.length) : '')) && path.length > (best?.path?.length ?? 0)) best = p;
  }
  const root = folder.split(/[\\/]\.claude[\\/]worktrees[\\/]/)[0].replace(/[\\/]+$/, '');
  const name = root.split(/[\\/]/).pop() || root || '/';
  return best ? { key: best.id, name: best.name || name } : { key: root, name };
}

export type Group<C extends Chat> = Place & { chats: C[] };

/** Sessions under their projects, the one worked in last first. */
export function groupChats<C extends Chat>(chats: C[], projects: HasPath[]): Group<C>[] {
  const groups = new Map<string, Group<C>>();
  for (const c of [...chats].sort((a, b) => b.updatedAtMs - a.updatedAtMs)) {
    const at = placeOf(c.folder, projects);
    const g = groups.get(at.key);
    if (g) g.chats.push(c);
    else groups.set(at.key, { ...at, chats: [c] });
  }
  return [...groups.values()];
}

/** How much of a group is picked. Ones already here are not for picking. */
export function pickedOf(chats: Chat[], picked: ReadonlySet<string>): 'all' | 'some' | 'none' {
  const open = chats.filter((c) => !c.imported);
  const n = open.filter((c) => picked.has(c.id)).length;
  return n === 0 ? 'none' : n === open.length ? 'all' : 'some';
}

/** Picks a whole group, or lets it go when all of it was picked. */
export function toggleGroup(chats: Chat[], picked: ReadonlySet<string>): Set<string> {
  const next = new Set(picked);
  const all = pickedOf(chats, picked) === 'all';
  for (const c of chats) {
    if (c.imported) continue;
    if (all) next.delete(c.id);
    else next.add(c.id);
  }
  return next;
}

export function toggle(id: string, picked: ReadonlySet<string>): Set<string> {
  const next = new Set(picked);
  if (!next.delete(id)) next.add(id);
  return next;
}
