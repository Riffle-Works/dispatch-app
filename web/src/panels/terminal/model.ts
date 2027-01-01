// What the terminal panel decides without React: which terminals are in it,
// where a new one starts, what a tab is called, which tab shows once one
// closes, and how wide it may be.
type P = { id: string; name?: string; path?: string };
type T = { id: string; name?: string | null; argv: string[]; cwd: string };
type Held = T & { state: string; startedAtMs: number; parent?: string | null };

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

/** A tab's words: the person's name for it, else its own, else the command it
 *  runs, else its project's, else its program (no folder). */
export function tabTitle(t: T, labels: Record<string, string>, projects: P[]): string {
  const command = t.argv.length === 3 && t.argv[1] === '-c' ? t.argv[2].trim().split('\n')[0] : '';
  return (
    labels[t.id] ||
    t.name ||
    command ||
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

/** A shell to type in, started with nothing to run. */
export const isShell = (t: Pick<T, 'argv'>) =>
  /^-?(?:(?:ba|z|fi|da|k|tc|c|pw)?sh|powershell|nu|cmd)(?:\.exe)?$/i.test(t.argv[0]?.split(/[\\/]/).pop() ?? '') &&
  t.argv.slice(1).every((a) => /^(?:-l|-i|-li|-il|--login)$/.test(a));

/** Terminals the app started for the person: id, and when it started (ids can come round again). */
export type Started = Readonly<Record<string, number>>;

/** Whether a terminal is the person's own: started for them here or from a
 *  conversation, or a bare shell no session started. An agent's session, and
 *  the shells on its page (`<session>.shell.<n>`), never are. */
export function isYours(t: Held & { conversation?: string | null }, started: Started): boolean {
  if (t.parent) return false;
  if (started[t.id] === t.startedAtMs || t.conversation) return true;
  return isShell(t) && !/\.shell\.\d+$/.test(t.name ?? '');
}

/** The panel's tabs: the person's running terminals, and the ended ones kept
 *  to be read (`kept`), without those just closed. */
export const tabsOf = <Q extends Held>(
  terminals: Q[],
  at: { started: Started; kept: ReadonlySet<string>; closed: ReadonlySet<string> }
): Q[] =>
  terminals.filter((t) => isYours(t, at.started) && !at.closed.has(t.id) && (t.state !== 'ended' || at.kept.has(t.id)));

/** The list, with terminals just started that it does not have yet. */
export const withFresh = <Q extends { id: string }>(terminals: Q[], fresh: readonly Q[]): Q[] =>
  fresh.length === 0 ? terminals : [...terminals, ...fresh.filter((f) => !terminals.some((t) => t.id === f.id))];

/** The least the panel takes, and the least it leaves the page beside it, px. */
export const DOCK_MIN = 320;
export const PAGE_MIN = 440;
/** The panel's width in a window `room` px wide: what was asked, as far as the page keeps its own. */
export const dockWidth = (room: number, asked: number) =>
  room > 0 ? Math.max(DOCK_MIN, Math.min(asked, room - PAGE_MIN)) : asked;
