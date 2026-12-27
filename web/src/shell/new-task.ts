// New task, from anywhere: the button on Tasks and the Board, ⌘K and the `C`
// key all open the one dialog the Shell keeps (`NewTask.tsx`). Pure besides
// its small store, for node --test.
import { useSyncExternalStore } from 'react';

/** `project`: the one it starts in; left out, the project in view. */
export type NewTaskAt = { open: boolean; project: string | null };

/** The shortcut, as the hints print it. */
export const NEW_TASK_KEY = 'C';

let at: NewTaskAt = { open: false, project: null };
const subs = new Set<() => void>();
const set = (next: NewTaskAt) => {
  at = next;
  subs.forEach((f) => f());
};

export const openNewTask = (project?: string | null) => set({ open: true, project: project ?? null });
export const closeNewTask = () => at.open && set({ ...at, open: false });
export const newTaskNow = () => at;
export const useNewTask = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => at
  );

/** Where a bare letter is the person's typing, or picks a menu's item. */
const TYPING =
  'input,textarea,select,[contenteditable=""],[contenteditable=true],[role=textbox],[role=combobox],[role=menu],[role=listbox],[role=dialog],[role=alertdialog]';

type Key = Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'repeat' | 'defaultPrevented' | 'isComposing'>;

/** Whether a key press asks for a new task: a bare `c`, outside anything that
 *  takes letters. */
export function isNewTaskKey(e: Key, target: { closest(selector: string): unknown } | null): boolean {
  if (e.defaultPrevented || e.repeat || e.isComposing) return false;
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false;
  return e.key.toLowerCase() === NEW_TASK_KEY.toLowerCase() && !target?.closest(TYPING);
}
