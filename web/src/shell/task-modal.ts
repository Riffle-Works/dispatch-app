// Which task the task modal shows: every "open this task" in the app goes
// through `openTaskModal`, so a task opens over the page you are on instead of
// replacing it. The full page (`show('task')`) stays one click away in the modal.
import { useSyncExternalStore } from 'react';

import { show } from './nav';

export type TaskRef = { project: string; id: string };

let open: TaskRef | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

export function openTaskModal(project: string, id: string) {
  open = { project, id };
  emit();
}

export function closeTaskModal() {
  open = null;
  emit();
}

const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};

export const useTaskModal = () => useSyncExternalStore(subscribe, () => open);

/** Opens a `{view, args}` target: a task in the modal, anything else as its panel. */
export function openTarget(target: { view: string; args: Record<string, unknown> }) {
  const { view, args } = target;
  if (view === 'task' && typeof args.project === 'string' && typeof args.id === 'string')
    openTaskModal(args.project, args.id);
  else show(view, args);
}
