import { useEffect, useRef } from 'react';

import { store } from './cache';
import type { Project, StatusDef, Task } from './core';
import { useLive, useStoreKey } from './live';
import { useRemote } from './remote';
import type { CoreClient } from './rpc';
import { readProject, TASK_EVENTS, TaskFeed } from './taskFeed';
import type { ProjectTasks } from './tasks';

// The task queries the Tasks tab, the board and a task's page read, each in
// the shared store like src/queries.ts's.

const loadProjects = (c: CoreClient) =>
  c.call('project.list', {}).then((r) => r.projects);

/** The feed that keeps each client's open tasks, and how many use it. */
const feeds = new WeakMap<CoreClient, { users: number; stop: () => void }>();

/** Every project's open tasks and statuses, read in one round and kept
 *  current by the task events (src/taskFeed.ts). The projects come from the
 *  store when it has them. */
export function useOpenTasks() {
  const { client, subscribe } = useRemote();
  const key = useStoreKey('tasks');
  const projectsKey = useStoreKey('projects');
  const load = async (c: CoreClient): Promise<ProjectTasks[]> => {
    const projects =
      store.get<Project[]>(projectsKey) ??
      (await store.load(projectsKey, () => loadProjects(c)));
    const had = store.get<ProjectTasks[]>(key);
    return Promise.all(
      projects.map((p) =>
        readProject(
          c,
          p,
          had?.find((l) => l.project.id === p.id)
        )
      )
    );
  };
  const live = useLive<ProjectTasks[]>('tasks', load, ['project.changed']);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (client === null) return;
    // Two tabs read this list; one feed keeps it for both.
    let shared = feeds.get(client);
    if (shared === undefined) {
      const feed = new TaskFeed({
        store,
        key,
        client,
        reread: () => store.load(key, () => loadRef.current(client)),
        projects: () => store.load(projectsKey, () => loadProjects(client)),
      });
      const wanted = new Set<string>(TASK_EVENTS);
      const off = subscribe((event) => {
        if (wanted.has(event.type)) feed.push(event);
      });
      shared = {
        users: 0,
        stop: () => {
          off();
          feed.stop();
        },
      };
      feeds.set(client, shared);
    }
    const mine = shared;
    mine.users++;
    return () => {
      if (--mine.users > 0) return;
      mine.stop();
      feeds.delete(client);
    };
  }, [client, key, projectsKey, subscribe]);
  return live;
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
    TASK_EVENTS,
    { when: (event) => event.project === project }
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
