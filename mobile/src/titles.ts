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

/** A run with its task's title. */
export type TitledRun = Run & { title: string };

/** Each run with its task's title, in the same order. */
export async function withTitles(
  client: CoreClient,
  runs: Run[]
): Promise<TitledRun[]> {
  const titles = await Promise.all(
    runs.map((r) => taskTitle(client, r.project, r.task))
  );
  return runs.map((r, i) => ({ ...r, title: titles[i] ?? r.task }));
}
