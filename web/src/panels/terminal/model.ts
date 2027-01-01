// What the Terminal panel decides without React: where a new terminal starts,
// what a tab is called, and which tab shows once one closes.
type P = { id: string; name?: string; path?: string };
type T = { id: string; name?: string | null; argv: string[]; cwd: string };

/** The project a terminal sits in: the one whose folder is its folder. */
export const projectAt = <Q extends P>(projects: Q[], cwd: string | undefined): Q | undefined =>
  cwd ? projects.find((p) => p.path && p.path === cwd) : undefined;

/** The first of `prefer` (project ids, best first) that still exists. */
export function defaultProject<Q extends P>(projects: Q[], prefer: (string | null | undefined)[]): Q | undefined {
  for (const id of prefer) {
    const p = id ? projects.find((x) => x.id === id) : undefined;
    if (p) return p;
  }
  return undefined;
}

/** A tab's words: the person's name for it, else its own, else its project's, else its program (no folder). */
export function tabTitle(t: T, labels: Record<string, string>, projects: P[]): string {
  return (
    labels[t.id] ||
    t.name ||
    projectAt(projects, t.cwd)?.name ||
    [t.argv[0]?.split(/[\\/]/).pop(), ...t.argv.slice(1)].join(' ').trim() ||
    'Terminal'
  );
}

/** The tab to show once `closed` goes: its right neighbour, else its left, else none. */
export function nextTab(tabs: string[], closed: string): string | null {
  const i = tabs.indexOf(closed);
  const rest = tabs.filter((id) => id !== closed);
  if (rest.length === 0) return null;
  return rest[Math.min(Math.max(i, 0), rest.length - 1)];
}
