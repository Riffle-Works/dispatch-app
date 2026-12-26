import type { CoreEvent, Project, StatusDef, Task } from './core';
import { type CoreClient, CoreError } from './rpc';
import { isDoneType } from './statuses';
import type { Store } from './store';
import type { ProjectTasks } from './tasks';

// Keeps the open tasks of every project (`ProjectTasks[]` in the store) as
// a fresh read would give them, from the core's task events. An event
// carries the fields that changed; what it does not carry (a new task, the
// tasks another one blocks, a parent's sub-issue count) is read for those
// tasks alone. No React here, so tests drive it directly.
//
// It works in rounds, one at a time: apply the events that came, read what
// they left unknown, take the answers in, and again while there is more. The
// core answers in the order it was asked, so events that come during the
// reads wait and go on top of the answers.

/** The events a feed takes. */
export const TASK_EVENTS = [
  'task.created',
  'task.changed',
  'task.removed',
] as const;

/** How long a burst of events collects before a round. */
const SETTLE_MS = 250;

/** More tasks than this to read, and the project's whole list is. */
const READ_MAX = 16;

type Caller = Pick<CoreClient, 'call'>;

/** A project's open tasks and statuses, read whole. A read that fails keeps
 *  what `had` holds and says so. */
export async function readProject(
  client: Caller,
  project: Project,
  had?: ProjectTasks
): Promise<ProjectTasks> {
  const [tasks, statuses] = await Promise.all([
    client.call('task.list', { project: project.id }).then(
      (r) => r.tasks,
      () => null
    ),
    client.call('project.statuses.get', { project: project.id }).then(
      (r) => r.statuses,
      () => null
    ),
  ]);
  return {
    project,
    tasks: tasks ?? had?.tasks ?? [],
    statuses: statuses ?? had?.statuses ?? [],
    ...(tasks === null || statuses === null ? { failed: true as const } : {}),
  };
}

const parentOf = (t: Task | null | undefined): string | null =>
  typeof t?.fields.parent === 'string' ? t.fields.parent : null;

function blockersOf(t: Task | null | undefined): string[] {
  const ids = t?.fields.blockedBy;
  return Array.isArray(ids) ? ids.filter((i) => typeof i === 'string') : [];
}

/** One project's list while events and answers change it. */
class Draft {
  readonly project: Project;
  private readonly tasks: Map<string, Task>;
  /** Tasks to read, and whether finding one open is no surprise. */
  private ask = new Map<string, boolean>();
  /** Whether only the project's whole list will do. */
  private whole: boolean;
  /** Whether the statuses were read: no event tells of a change to them. */
  private checked = false;
  private changed = false;

  constructor(private from: ProjectTasks) {
    this.project = from.project;
    this.tasks = new Map(from.tasks.map((t) => [t.id, t]));
    // Another machine's board also changes in ways a phone is never told
    // of (`board.reset`), so its events only say when to read it.
    this.whole = from.failed === true || Boolean(from.project.home);
  }

  private isOpen(t: Task): boolean {
    const type = this.from.statuses.find((s) => s.name === t.fields.status)?.type;
    return !isDoneType(type ?? 'backlog');
  }

  event(event: CoreEvent): void {
    const id = event.id;
    if (typeof id !== 'string') {
      this.whole = true;
      return;
    }
    const known = this.tasks.get(id);
    if (event.type === 'task.removed') {
      // A done task is not in the list, so nor is what its parent was.
      if (known === undefined)
        for (const t of this.tasks.values())
          if ((t.subIssues?.done ?? 0) > 0) this.whole = true;
      this.ask.delete(id);
      // It may be back since: the list can be newer than this event, and
      // the event that restored it lost with the link.
      if (known !== undefined) this.ask.set(id, true);
      else this.put(id, null);
      return;
    }
    const fields = event.fields as Record<string, unknown> | undefined;
    const rev = event.rev;
    if (!fields || typeof fields !== 'object' || typeof rev !== 'number') {
      this.whole = true;
      return;
    }
    if (known === undefined || event.type === 'task.created') {
      const expected = event.type === 'task.created' || 'status' in fields;
      this.ask.set(id, expected || this.ask.get(id) === true);
      // Its old parent has one sub-issue less, and nothing here names it.
      if (event.type === 'task.changed' && 'parent' in fields)
        this.whole = true;
      return;
    }
    // A task's key follows from its number, and only the core knows how.
    if ('number' in fields) this.ask.set(id, true);
    const revs = { ...known.revs };
    const next = { ...known.fields };
    for (const [name, value] of Object.entries(fields)) {
      if ((revs[name] ?? 0) > rev) continue;
      revs[name] = rev;
      next[name] = value;
    }
    this.put(id, { ...known, fields: next, revs });
  }

  /** Whether something is left to read. */
  get unknown(): boolean {
    return this.whole || !this.checked || this.ask.size > 0;
  }

  /** Reads what is unknown. */
  async fill(client: Caller): Promise<void> {
    const project = this.project.id;
    if (this.whole || this.ask.size > READ_MAX) {
      this.from = await readProject(client, this.project, this.list());
      this.tasks.clear();
      for (const t of this.from.tasks) this.tasks.set(t.id, t);
      this.ask.clear();
      this.whole = this.changed = false;
      this.checked = true;
      return;
    }
    const asked = [...this.ask];
    this.ask = new Map();
    const statuses = this.checked
      ? null
      : client
          .call('project.statuses.get', { project })
          .then((r) => r.statuses, () => null);
    this.checked = true;
    const answers = await Promise.all(
      asked.map(([id]) =>
        client.call('task.get', { project, id }).then(
          // One that moved to another project is followed there.
          (t) => (t.project === project && t.id === id ? t : null),
          (error: unknown) =>
            error instanceof CoreError && error.kind === 'not_found'
              ? null
              : undefined
        )
      )
    );
    const now = await statuses;
    if (now && JSON.stringify(now) !== JSON.stringify(this.from.statuses))
      this.whole = true;
    asked.forEach(([id, expected], i) => {
      const task = answers[i];
      if (task === undefined) this.whole = true;
      else {
        // Open all along: the list missed more than this task.
        if (task && !expected && this.isOpen(task) && !this.tasks.has(id))
          this.whole = true;
        this.put(id, task && { ...task, records: [] });
      }
    });
  }

  /** Makes `id` be `next`, or gone, and asks for the tasks that show it. */
  private put(id: string, next: Task | null): void {
    const prev = this.tasks.get(id);
    const kept = next !== null && this.isOpen(next) ? next : undefined;
    if (prev !== undefined || kept !== undefined) this.changed = true;
    if (kept === undefined) this.tasks.delete(id);
    else this.tasks.set(id, kept);
    const parents = [parentOf(prev), parentOf(next)];
    if (
      prev === undefined ||
      kept === undefined ||
      parents[0] !== parents[1]
    )
      for (const p of parents) this.related(p);
    const blockers = new Set(blockersOf(next));
    const before = blockersOf(prev);
    if (
      prev !== undefined &&
      next !== null &&
      before.length === blockers.size &&
      before.every((b) => blockers.has(b))
    )
      return;
    for (const t of this.tasks.values())
      if ((t.blocks?.includes(id) ?? false) !== blockers.has(t.id))
        this.related(t.id);
  }

  private related(id: string | null): void {
    if (id !== null && this.tasks.has(id)) this.ask.set(id, true);
  }

  /** The list as it is now: the one it came from when nothing changed. */
  list(): ProjectTasks {
    if (!this.changed) return this.from;
    // The core lists tasks by id.
    const tasks = [...this.tasks.values()].sort((a, b) =>
      a.id < b.id ? -1 : 1
    );
    this.from = { ...this.from, tasks };
    this.changed = false;
    return this.from;
  }
}

export interface TaskFeedOptions {
  store: Store;
  key: string;
  client: Caller;
  /** Reads every project again, into the store. */
  reread: () => Promise<unknown>;
  /** The projects as the core has them now. */
  projects: () => Promise<Project[]>;
  settleMs?: number;
}

export class TaskFeed {
  private queue: CoreEvent[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running = false;
  private stopped = false;

  constructor(private readonly o: TaskFeedOptions) {}

  push(event: CoreEvent): void {
    if (this.stopped) return;
    this.queue.push(event);
    if (this.running || this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run();
    }, this.o.settleMs ?? SETTLE_MS);
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) clearTimeout(this.timer);
  }

  private async run(): Promise<void> {
    this.running = true;
    try {
      while (this.queue.length > 0 && !this.stopped) await this.round();
    } catch {
      // A lost link: everything is read again once it is back.
    } finally {
      this.running = false;
    }
  }

  /** Takes in the events that came, and reads until nothing is unknown. */
  private async round(): Promise<void> {
    const { store, key, client } = this.o;
    // A whole read in flight may be older than these events, and writing
    // now would discard it. Another may follow it at once, so look again.
    for (let read = store.loading(key); read; read = store.loading(key))
      await read.catch(() => undefined);
    if (this.stopped) return;
    const loads = store.loads(key);
    const lists = store.get<ProjectTasks[]>(key);
    const events = this.queue;
    this.queue = [];
    const named = new Set(events.map((e) => e.project));
    if (lists === undefined) {
      await this.o.reread();
      return;
    }
    const drafts = new Map(
      lists
        .filter((l) => named.has(l.project.id))
        .map((l) => [l.project.id, new Draft(l)])
    );
    // A project added since the lists were read, or not one of the phone's.
    if (drafts.size < named.size) {
      const projects = await this.o.projects().catch(() => []);
      if (this.stopped || store.loads(key) !== loads) return;
      if (projects.some((p) => named.has(p.id) && !drafts.has(p.id))) {
        await this.o.reread();
        return;
      }
    }
    for (const event of events)
      drafts.get(event.project as string)?.event(event);
    let left = [...drafts.values()];
    while (left.length > 0) {
      const now = store.get<ProjectTasks[]>(key) ?? lists;
      const next = now.map((l) => drafts.get(l.project.id)?.list() ?? l);
      if (next.some((l, i) => l !== now[i])) store.set(key, next);
      left = left.filter((d) => d.unknown);
      await Promise.all(left.map((d) => d.fill(client)));
      // A whole read asked for since then says all of this and more.
      if (this.stopped || store.loads(key) !== loads) return;
    }
  }
}
