// Each session's dock (`panes.ts`), kept per viewer in localStorage and told
// to whoever shows it: the session page, the terminal page, and an agent that
// opened its browser while neither was on screen.
import { useCallback, useEffect, useState } from 'react';

import { type Dock, parse, present, type PaneId } from './panes';

const key = (session: string) => `session.panes.${session}`;
const subs = new Set<(session: string) => void>();

const read = (session: string | undefined) => parse(session ? localStorage.getItem(key(session)) : null);

export function setDock(session: string, f: (d: Dock) => Dock) {
  try {
    localStorage.setItem(key(session), JSON.stringify(f(read(session))));
  } catch {}
  subs.forEach((s) => s(session));
}

/** Adds a pane to a session's dock without covering the one in front. */
export const presentPane = (session: string, pane: PaneId) => setDock(session, (d) => present(d, pane));

/** The same, the first time only: once closed, it stays closed. */
export function presentOnce(session: string, pane: PaneId) {
  const seen = `session.presented.${session}.${pane}`;
  if (localStorage.getItem(seen)) return;
  localStorage.setItem(seen, '1');
  presentPane(session, pane);
}

export function useDock(session: string | undefined) {
  const [dock, show] = useState<Dock>(() => read(session));
  useEffect(() => {
    show(read(session));
    const on = (s: string) => s === session && show(read(session));
    subs.add(on);
    return () => void subs.delete(on);
  }, [session]);
  const set = useCallback((f: (d: Dock) => Dock) => session && setDock(session, f), [session]);
  return [dock, set] as const;
}
