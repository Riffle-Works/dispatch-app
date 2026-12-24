// The open tasks of a project under what holds them, for the Projects page:
// their milestone, else their board project, else nothing (`null`).
// Pure, for node --test.
import { byOrder, isContainer, milestoneOf, type PlaceTask, projectOf } from '../../views/issue/place.ts';
import { runAction } from '../../views/issue/run-action.ts';

type Placed = PlaceTask & { project: string };

/** Open tasks by the id of their milestone or project, each list in order. */
export function openByPlace<T extends Placed>(tasks: readonly T[]): Map<string | null, T[]> {
  const out = new Map<string | null, T[]>();
  for (const t of tasks) {
    // With no runs, only an open task that is not a container can dispatch.
    if (isContainer(t) || runAction([], t).kind !== 'dispatch') continue;
    const at = (milestoneOf(tasks, t) ?? projectOf(tasks, t))?.id ?? null;
    const list = out.get(at);
    if (list) list.push(t);
    else out.set(at, [t]);
  }
  for (const [at, list] of out) out.set(at, byOrder(list));
  return out;
}
