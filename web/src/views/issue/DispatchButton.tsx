// Dispatch: start an agent run on a task (the core's default agent) and show
// it, or open the run already live on it. The issue page's header button, the
// issue rows' menu and `d` key, and the ⌘K entry all go through `dispatchOrOpen`;
// the issue list's selection bar goes through `dispatchMany`. A milestone's
// header dispatches the whole milestone (MilestoneDispatch.tsx).
import { ArrowUpRightIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { StopRun } from '@/components/StopRun';
import { call, runsNow, type Task, useRuns } from '@/core/store';
import { show } from '@/shell/nav';
import { closeTaskModal } from '@/shell/task-modal';
import { Button } from '@/ui/button';

import { dispatchReport, planDispatch } from './bulk-dispatch';
import { DispatchSplit } from './DispatchSplit';
import { MilestoneHeaderDispatch } from './MilestoneDispatch';
import { kindOf } from './place';
import { failureText, runAction, runActionLabel, startParams, type TaskLike } from './run-action';

// Tasks with a start on its way: a second press meanwhile does nothing.
const starting = new Set<string>();

/** Shows a run's page, closing the task modal if it is over it. */
function openRun(run: string) {
  closeTaskModal();
  show('run', { run });
}

/**
 * Opens the task's live run, or starts one and opens it. Decides from the
 * store's runs at the moment it is called. Rejects with the core's error.
 */
export async function dispatchOrOpen(task: TaskLike, context?: string): Promise<void> {
  const action = runAction(runsNow(), task);
  if (action.kind === 'open') return openRun(action.run);
  if (action.kind === 'none') return;
  const key = `${task.project}/${task.id}`;
  if (starting.has(key)) return;
  starting.add(key);
  try {
    const run = await call('run.start', startParams(task, context));
    openRun(run.id);
  } finally {
    starting.delete(key);
  }
}

/**
 * Starts a run on each task that can take one (skipping done tasks and ones
 * already running, as `dispatchOrOpen` would) and reports in a toast. Stays
 * on the list: with many runs there is no one page to show.
 */
export async function dispatchMany(tasks: readonly (TaskLike & { key?: string | null })[], context?: string): Promise<void> {
  const plan = planDispatch(runsNow(), tasks);
  // A start already on its way counts as running.
  const pending = plan.start.filter((t) => starting.has(`${t.project}/${t.id}`));
  plan.start = plan.start.filter((t) => !pending.includes(t));
  plan.running.push(...pending);
  for (const t of plan.start) starting.add(`${t.project}/${t.id}`);
  const results = await Promise.allSettled(
    plan.start.map((t) => call('run.start', startParams(t, context)).finally(() => starting.delete(`${t.project}/${t.id}`)))
  );
  const failed = plan.start.filter((_, i) => results[i].status === 'rejected');
  const report = dispatchReport(plan, failed);
  if (report.ok) toast.success(report.title);
  else toast.error(report.title, { description: report.description });
}

/** The task's Dispatch split button (or Open run), with the core's error beside it on failure;
 * a milestone's dispatches the whole milestone. */
export function DispatchButton({ task }: { task: Task }) {
  if (kindOf(task) === 'milestone') return <MilestoneHeaderDispatch key={task.id} project={task.project} milestone={task.id} />;
  return <TaskDispatchButton task={task} />;
}

function TaskDispatchButton({ task }: { task: Task }) {
  const runs = useRuns();
  const action = runAction(runs, task);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [task.id]);
  if (action.kind === 'none') return null;
  const go = async (context?: string) => {
    setError(null);
    setBusy(true);
    try {
      await dispatchOrOpen(task, context);
    } catch (e) {
      setError(failureText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {error && (
        <span role="alert" className="text-red max-w-64 truncate text-[12px]" title={error}>
          {error}
        </span>
      )}
      {action.kind === 'open' ? (
        <>
          <StopRun key={action.run} run={action.run} />
          <Button size="xs" variant="secondary" disabled={busy} onClick={() => void go()}>
            <ArrowUpRightIcon />
            {runActionLabel(action)}
          </Button>
        </>
      ) : (
        <DispatchSplit disabled={busy} onDispatch={(context) => void go(context)} />
      )}
    </>
  );
}
