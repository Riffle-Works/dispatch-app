// Which task the task modal shows: every "open this task" in the app goes
// through `openTaskModal`, so a task opens over the page you are on instead of
// replacing it. The full page (`show('task')`) stays one click away in the modal.
import { showPage } from '@/panels/terminal/open';

import { hideTask, showTask, type TaskRef, useTask } from './nav';

export type { TaskRef };

export const openTaskModal = (project: string, id: string) => showTask({ project, id });
export const closeTaskModal = hideTask;
export const useTaskModal = useTask;

/** Opens a `{view, args}` target: a task in the modal, a terminal where it
 *  belongs, anything else as its panel. */
export function openTarget(target: { view: string; args: Record<string, unknown> }) {
  const { view, args } = target;
  if (view === 'task' && typeof args.project === 'string' && typeof args.id === 'string')
    openTaskModal(args.project, args.id);
  else showPage(view, args);
}
