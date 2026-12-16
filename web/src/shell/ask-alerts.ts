// Which asks to tell the person about outside the window: each new one once
// (a notification), all of them as a count (the Dock). Asks already waiting
// when the app starts only count: the window shows them pinned. Pure, for
// node --test; `AskAlerts` in Shell.tsx does the telling.

export type Seen = { ready: boolean; ids: ReadonlySet<string> };

export const NOTHING_SEEN: Seen = { ready: false, ids: new Set() };

/** The asks to notify about now, and what is seen after. The first call
 *  (the first snapshot) notifies none. */
export function newAsks<T extends { item: string }>(seen: Seen, asks: readonly T[]): { notify: T[]; seen: Seen } {
  const ids = new Set(asks.map((a) => a.item));
  const notify = seen.ready ? asks.filter((a) => !seen.ids.has(a.item)) : [];
  return { notify, seen: { ready: true, ids } };
}

/** How long after a notification bringing the window forward opens its ask. */
export const OPEN_WITHIN_MS = 5 * 60_000;

/** The ask to open when the window comes forward: the last one notified,
 *  while it is recent and still waits. */
export function askToOpen(
  last: { item: string; atMs: number } | null,
  now: number,
  waiting: ReadonlySet<string>
): string | null {
  if (!last || now - last.atMs > OPEN_WITHIN_MS || !waiting.has(last.item)) return null;
  return last.item;
}
