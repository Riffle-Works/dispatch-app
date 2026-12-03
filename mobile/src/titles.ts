import type { Run } from './core';
import type { CoreClient } from './rpc';
import { titleOf } from './runs';

// Runs name their task by id; the screens show its title. Titles barely
// change, so each is read once per connection with `task.get` and kept.

const cache = new WeakMap<CoreClient, Map<string, Promise<string>>>();

/** The title of one task, read once per connection. Its id on failure. */
export function taskTitle(
  client: CoreClient,
  project: string,
  task: string
): Promise<string> {
  let known = cache.get(client);
  if (known === undefined) {
    known = new Map();
    cache.set(client, known);
  }
  const key = `${project}/${task}`;
  let title = known.get(key);
  if (title === undefined) {
    title = client
      .call('task.get', { project, id: task })
      .then((t) => titleOf(t.fields, task))
      .catch(() => {
        known.delete(key);
        return task;
      });
    known.set(key, title);
  }
  return title;
}

const names = new WeakMap<CoreClient, Promise<Map<string, string>>>();

/** A project's name, read once per connection; its id when unknown. */
export async function projectName(
  client: CoreClient,
  project: string
): Promise<string> {
  let all = names.get(client);
  if (all === undefined) {
    all = client
      .call('project.list', {})
      .then((r) => new Map(r.projects.map((p) => [p.id, p.name])))
      .catch(() => new Map<string, string>());
    names.set(client, all);
  }
  return (await all).get(project) ?? project;
}

/** A run with its task's title and its project's name. */
export type TitledRun = Run & { title: string; projectName: string };

/** Each run with its task's title and project's name, in the same order. */
export async function withTitles(
  client: CoreClient,
  runs: Run[]
): Promise<TitledRun[]> {
  const [titles, projects] = await Promise.all([
    Promise.all(runs.map((r) => taskTitle(client, r.project, r.task))),
    Promise.all(runs.map((r) => projectName(client, r.project))),
  ]);
  return runs.map((r, i) => ({
    ...r,
    title: titles[i] ?? r.task,
    projectName: projects[i] ?? r.project,
  }));
}
