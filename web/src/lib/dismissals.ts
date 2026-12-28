// Dismissing something that waits on you, with a moment to take it back. The
// core has no way to undo a dismissal, and a dismissed run stays out of Coming
// in and loses its Merge, so the window holds the word for a few seconds
// before it sends it. Kept here and not in a row, so leaving the page neither
// loses the Undo nor the dismissal. Closing the window in that time leaves the
// item where it was.
import { useSyncExternalStore } from 'react';

export const HOLD_MS = 8000;

export type Dismissal = { state: 'held' } | { state: 'sent' } | { state: 'refused'; why: unknown };
type Send = (item: string) => Promise<unknown>;

/** An item that comes back later is another one to dismiss. */
export const keyOf = (it: { item: string; atMs: number }) => `${it.item}@${it.atMs}`;

/** The dismissals of one window. `later` starts a timer and answers how to stop it. */
export function dismissals(send: Send, later: (f: () => void, ms: number) => () => void) {
  let all: ReadonlyMap<string, Dismissal> = new Map();
  const stops = new Map<string, () => void>();
  const subs = new Set<() => void>();
  const put = (key: string, d: Dismissal | null) => {
    const next = new Map(all);
    if (d) next.set(key, d);
    else next.delete(key);
    all = next;
    for (const f of subs) f();
  };
  return {
    get: (key: string) => all.get(key),
    subscribe: (f: () => void) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    hold(it: { item: string; atMs: number }) {
      const key = keyOf(it);
      const now = all.get(key)?.state;
      if (now === 'held' || now === 'sent') return;
      put(key, { state: 'held' });
      stops.set(
        key,
        later(() => {
          stops.delete(key);
          put(key, { state: 'sent' });
          send(it.item).catch((why: unknown) => put(key, { state: 'refused', why }));
        }, HOLD_MS)
      );
    },
    undo(it: { item: string; atMs: number }) {
      const key = keyOf(it);
      const stop = stops.get(key);
      if (!stop) return;
      stop();
      stops.delete(key);
      put(key, null);
    },
  };
}

export type Dismissals = ReturnType<typeof dismissals>;

export function useDismissal(from: Dismissals, it: { item: string; atMs: number }): Dismissal | undefined {
  return useSyncExternalStore(from.subscribe, () => from.get(keyOf(it)));
}
