// What a task's Dispatch control does, from the runs the store holds: open
// the live run, start one, or nothing (a container, or a task that is done).
// Pure (no imports), so `node --test` runs run-action.test.mjs.

export interface RunLike {
  id: string;
  project: string;
  /** The task's id, or its key (`CORE-15`) when it was started by key. */
  task: string;
  state: string;
  updatedAtMs: number;
  /** Who it waits on (its person, a check); non-empty means it still holds the task. */
  waitingOn?: readonly unknown[] | null;
}

export interface TaskLike {
  id: string;
  key?: string | null;
  project: string;
  fields: Record<string, unknown>;
}

/** Run states with an agent or its checks still going: the run holds the task. */
export const LIVE_RUN_STATES: ReadonlySet<string> = new Set(['starting', 'working', 'fixing', 'waiting', 'checking', 'reviewing']);

/** Whether a run still holds its task: a live state, or someone it waits on. */
export const isLive = (r: Pick<RunLike, 'state' | 'waitingOn'>): boolean =>
  LIVE_RUN_STATES.has(r.state) || (r.waitingOn?.length ?? 0) > 0;

const DONE: ReadonlySet<string> = new Set(['done', 'landed', 'canceled', 'dropped']);
const CONTAINERS: ReadonlySet<string> = new Set(['project', 'milestone', 'initiative']);

export type RunAction = { kind: 'open'; run: string } | { kind: 'dispatch' } | { kind: 'none' };

/** The task's newest live run, or null. A run names its task by id or by key. */
export function liveRun<R extends RunLike>(runs: readonly R[], project: string, task: string, key?: string | null): R | null {
  let best: R | null = null;
  for (const r of runs) {
    if (r.project !== project || (r.task !== task && (!key || r.task !== key)) || !isLive(r)) continue;
    if (!best || r.updatedAtMs > best.updatedAtMs) best = r;
  }
  return best;
}

/** Open its live run; else dispatch, unless it is a container or done (as the phone's Start). */
export function runAction(runs: readonly RunLike[], task: TaskLike): RunAction {
  const live = liveRun(runs, task.project, task.id, task.key);
  if (live) return { kind: 'open', run: live.id };
  const kind = typeof task.fields.kind === 'string' && task.fields.kind ? task.fields.kind : 'task';
  if (CONTAINERS.has(kind)) return { kind: 'none' };
  if (DONE.has(String(task.fields.status ?? ''))) return { kind: 'none' };
  return { kind: 'dispatch' };
}

/** The control's label for an action. */
export const runActionLabel = (a: RunAction) => (a.kind === 'open' ? 'Open run' : 'Dispatch');

/** A failure's words, as the core said them. */
export const failureText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** `run.start`'s params: `context` only when the text has something in it. */
export function startParams(task: { project: string; id: string }, context?: string) {
  const extra = context?.trim();
  return extra ? { project: task.project, task: task.id, context: extra } : { project: task.project, task: task.id };
}
