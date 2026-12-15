// Dispatching many tasks at once (the issue list's selection bar): which of
// them start a run, which are skipped and why, and the toast that reports it.
// Same rules as one task's Dispatch (`run-action.ts`). Pure, so `node --test`
// runs bulk-dispatch.test.mjs.
import { liveRun, runAction, type RunLike, type TaskLike } from './run-action.ts';

export interface DispatchPlan<T extends TaskLike> {
  start: T[];
  /** Tasks with a live run already. */
  running: T[];
  /** Done or canceled tasks, and containers (projects, milestones). */
  skipped: T[];
}

/** Sorts the selected tasks into those to start and those to leave. */
export function planDispatch<T extends TaskLike>(runs: readonly RunLike[], tasks: readonly T[]): DispatchPlan<T> {
  const plan: DispatchPlan<T> = { start: [], running: [], skipped: [] };
  for (const t of tasks) {
    if (liveRun(runs, t.project, t.id, t.key)) plan.running.push(t);
    else if (runAction(runs, t).kind === 'dispatch') plan.start.push(t);
    else plan.skipped.push(t);
  }
  return plan;
}

/** A task's name in a toast: its title, else its key; never a raw id. */
export function taskName(t: TaskLike & { key?: string | null }): string {
  const title = typeof t.fields.title === 'string' ? t.fields.title.trim() : '';
  return title || t.key || 'Untitled';
}

/**
 * The toast after a bulk Dispatch: `3 dispatched · 1 already running`, and,
 * when starts failed, the failed tasks by name as its description.
 */
export function dispatchReport<T extends TaskLike & { key?: string | null }>(
  plan: DispatchPlan<T>,
  failed: readonly T[]
): { title: string; description?: string; ok: boolean } {
  const started = plan.start.length - failed.length;
  const parts: string[] = [];
  if (started) parts.push(`${started} dispatched`);
  if (failed.length) parts.push(`${failed.length} failed`);
  if (plan.running.length) parts.push(`${plan.running.length} already running`);
  if (plan.skipped.length) parts.push(`${plan.skipped.length} skipped`);
  const title = parts.join(' · ') || 'Nothing to dispatch';
  if (!failed.length) return { title, ok: true };
  return { title, description: `Failed: ${failed.map(taskName).join(', ')}`, ok: false };
}
