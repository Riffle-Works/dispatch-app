// Where the window is: the panel shown in the middle, the arguments each panel
// was last opened with (the GPUI host's `panel.show {mod, args}` and `args()`),
// the task open over it, and back/forward through them (`history.ts`). Kept
// outside React so a click re-renders only what reads it.
import { useSyncExternalStore } from 'react';

import * as H from './history';

export type TaskRef = H.TaskRef;
type Nav = {
  view: string;
  args: Record<string, Record<string, unknown>>;
  task: TaskRef | null;
  seq: number;
};

/** The view the window opens on: Tasks, every launch. */
export const initialView = (): string => 'issues';

let nav: Nav = { view: initialView(), args: {}, task: null, seq: 0 };
let history = H.start({ view: nav.view, args: undefined, task: null });
// The project last opened in any panel: the one "in view" once the person
// moves to a panel without one (a new terminal starts there).
let project: string | null = null;
const note = (args?: Record<string, unknown>) => {
  if (typeof args?.project === 'string') project = args.project;
};
/** The project last shown, if any. */
export const projectInView = () => project;
const subs = new Set<() => void>();
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
const emit = () => subs.forEach((f) => f());
/** A page's own project picker changed it (or the page came back on screen). */
export const setProjectInView = (id: string | null | undefined) => {
  const was = project;
  note({ project: id });
  if (project !== was) emit();
};
export const useProjectInView = () => useSyncExternalStore(subscribe, projectInView);

/** Moves the window to a place: its panel, the arguments, the task over it. */
function put(view: string, args: Record<string, unknown> | undefined, task: TaskRef | null) {
  note(args);
  nav = { view, args: args ? { ...nav.args, [view]: args } : nav.args, task, seq: nav.seq + 1 };
}
const record = () => {
  history = H.go(history, { view: nav.view, args: nav.args[nav.view], task: nav.task });
};

/** Shows a panel, optionally with arguments it reads through `usePanelArgs`. */
export function show(view: string, args?: Record<string, unknown>) {
  put(view, args, nav.task);
  record();
  emit();
}

/** Sets a panel's arguments without showing it: for a panel shown inside
 *  another (Customize inside Settings), so the host stays on screen. */
export function setPanelArgs(view: string, args: Record<string, unknown>) {
  note(args);
  nav = { ...nav, args: { ...nav.args, [view]: args }, seq: nav.seq + 1 };
  emit();
}

/** Opens a task over the page you are on (`task-modal.ts`). */
export function showTask(task: TaskRef) {
  nav = { ...nav, task, seq: nav.seq + 1 };
  record();
  emit();
}

/** Closes the task over the page. */
export function hideTask() {
  if (!nav.task) return;
  nav = { ...nav, task: null, seq: nav.seq + 1 };
  history = H.closeTask(history);
  emit();
}

function travel(to: H.History) {
  if (to === history) return;
  history = to;
  const p = H.here(history);
  put(p.view, p.args, p.task);
  emit();
}
export const goBack = () => travel(H.back(history));
export const goForward = () => travel(H.forward(history));

/** Whether back and forward lead anywhere, for the arrows. */
export function useHistory() {
  const back = useSyncExternalStore(subscribe, () => H.canBack(history));
  const forward = useSyncExternalStore(subscribe, () => H.canForward(history));
  return { back, forward };
}

export const useView = () => useSyncExternalStore(subscribe, () => nav.view);
export const useTask = () => useSyncExternalStore(subscribe, () => nav.task);

const noArgs = {};
/** The arguments `show(name, args)` last passed to this panel, and a stamp per call. */
export function usePanelArgs<T extends Record<string, unknown>>(name: string): T & { _seq?: number } {
  return useSyncExternalStore(subscribe, () => (nav.args[name] ?? noArgs) as T);
}
