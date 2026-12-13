import type { Project, Run } from './core';
import { titleOf } from './runs';

// Runs name their task by id; the screens show its title. Titles barely
// change, so each is read once with `task.get` and kept in the store across
// launches: a list draws with every title it ever showed, and only a task
// never seen before costs a call.

/** Titles by `project/task`. */
export type Titles = Record<string, string>;

export const titleKey = (project: string, task: string) => `${project}/${task}`;

/** A run with its task's title and its project's name. */
export type TitledRun = Run & { title: string; projectName: string };

/** What a run's row reads while its task's title is unknown: never an id. */
export const UNTITLED = 'Untitled task';

/** Each run with its title and project name; never an id while unknown. */
export function withTitles(
  runs: readonly Run[],
  titles: Titles | undefined,
  projects: readonly Project[] | undefined
): TitledRun[] {
  const names = new Map((projects ?? []).map((p) => [p.id, p.name]));
  return runs.map((r) => ({
    ...r,
    title: titles?.[titleKey(r.project, r.task)] ?? UNTITLED,
    projectName: names.get(r.project) ?? '',
  }));
}

/** The tasks among `runs` (or any task references) with no title yet, each
 *  once. */
export function missingTitles(
  runs: readonly { project: string; task: string }[],
  titles: Titles | undefined
): { project: string; task: string }[] {
  const seen = new Set<string>();
  const missing: { project: string; task: string }[] = [];
  for (const r of runs) {
    const key = titleKey(r.project, r.task);
    if (titles?.[key] !== undefined || seen.has(key)) continue;
    seen.add(key);
    missing.push({ project: r.project, task: r.task });
  }
  return missing;
}

/** A task's title as `task.get` gives it; its key, else "Untitled task",
 *  when it has none. Never its id. */
export function titleFromTask(task: {
  fields: Record<string, unknown>;
  key?: string | null;
}): string {
  return titleOf(task.fields, task.key ?? UNTITLED);
}

/** Whether a row drawn for `a` reads the same for `b`, so a list can keep
 *  the row when only another run changed. */
export function sameRow(a: TitledRun, b: TitledRun): boolean {
  return (
    a.id === b.id &&
    a.title === b.title &&
    a.projectName === b.projectName &&
    a.state === b.state &&
    a.reason === b.reason &&
    a.updatedAtMs === b.updatedAtMs &&
    a.pr?.number === b.pr?.number
  );
}
