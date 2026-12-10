// Where the window is: the panel shown in the middle, and the arguments each
// panel was last opened with (the GPUI host's `panel.show {mod, args}` and
// `args()`). Kept outside React so a click re-renders only what reads it.
import { useSyncExternalStore } from 'react';

type Nav = { view: string; args: Record<string, Record<string, unknown>>; seq: number };

/** The view the window opens on: the last one shown. */
export function initialView(): string {
  try {
    return localStorage.getItem('frame.view') ?? 'overseer';
  } catch {
    return 'overseer';
  }
}

let nav: Nav = { view: initialView(), args: {}, seq: 0 };
const subs = new Set<() => void>();
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));

/** Shows a panel, optionally with arguments it reads through `usePanelArgs`. */
export function show(view: string, args?: Record<string, unknown>) {
  nav = {
    view,
    args: args ? { ...nav.args, [view]: args } : nav.args,
    seq: nav.seq + 1,
  };
  try {
    localStorage.setItem('frame.view', view);
  } catch {}
  subs.forEach((f) => f());
}

/** Sets a panel's arguments without showing it: for a panel shown inside
 *  another (Customize inside Settings), so the host stays on screen. */
export function setPanelArgs(view: string, args: Record<string, unknown>) {
  nav = { ...nav, args: { ...nav.args, [view]: args }, seq: nav.seq + 1 };
  subs.forEach((f) => f());
}

export const useView = () => useSyncExternalStore(subscribe, () => nav.view);

const noArgs = {};
/** The arguments `show(name, args)` last passed to this panel, and a stamp per call. */
export function usePanelArgs<T extends Record<string, unknown>>(name: string): T & { _seq?: number } {
  return useSyncExternalStore(subscribe, () => (nav.args[name] ?? noArgs) as T);
}
