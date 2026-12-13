import { store } from './cache';
import type { Project, StatusDef, Task } from './core';
import { useLive, useStoreKey } from './live';
import type { CoreClient } from './rpc';
import type { ProjectTasks } from './tasks';

// The task queries the Tasks tab, the board and a task's page read, each in
// the shared store like src/queries.ts's.

/** What changes a task list: one made, changed or removed. */
const TASK_EVENTS = ['task.created', 'task.changed', 'task.removed'] as const;

const loadProjects = (c: CoreClient) =>
  c.call('project.list', {}).then((r) => r.projects);

/** Every project's open tasks and statuses, in one round of reads. The
 *  projects come from the store when it has them. */
export function useOpenTasks() {
  const projectsKey = useStoreKey('projects');
  const load = async (c: CoreClient): Promise<ProjectTasks[]> => {
    const projects =
      store.get<Project[]>(projectsKey) ??
      (await store.load(projectsKey, () => loadProjects(c)));
    return Promise.all(
      projects.map(async (project) => {
        const [tasks, statuses] = await Promise.all([
          c
            .call('task.list', { project: project.id })
            .then((r) => r.tasks)
            .catch(() => [] as Task[]),
          c
            .call('project.statuses.get', { project: project.id })
            .then((r) => r.statuses)
            .catch(() => [] as StatusDef[]),
        ]);
        return { project, tasks, statuses };
      })
    );
  };
  return useLive<ProjectTasks[]>('tasks', load, [
    ...TASK_EVENTS,
    'project.changed',
  ]);
}

/** A project's statuses in its order; none until a project is picked. */
export function useStatuses(project: string | null) {
  return useLive<StatusDef[]>(
    `statuses/${project ?? 'none'}`,
    async (c) =>
      project === null
        ? []
        : (await c.call('project.statuses.get', { project })).statuses,
    ['project.changed']
  );
}

/** Every task of a project, done ones too, for its board. */
export function useBoardTasks(project: string | null) {
  return useLive<Task[]>(
    `board/${project ?? 'none'}`,
    async (c) =>
      project === null
        ? []
        : (await c.call('task.list', { project, all: true })).tasks,
    TASK_EVENTS
  );
}

/** One task, read again when an event names it. */
export function useTask(project: string, id: string) {
  return useLive<Task>(
    `task/${project}/${id}`,
    (c) => c.call('task.get', { project, id }),
    [...TASK_EVENTS, 'task.appended'],
    { when: (event) => event.id === id }
  );
}
