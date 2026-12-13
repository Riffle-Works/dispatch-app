// Dispatch: start an agent run on a task (the core's default agent) and show
// it, or open the run already live on it. The issue page's header button, the
// issue rows' menu and `d` key, and the ⌘K entry all go through `dispatchOrOpen`.
import { ArrowUpRightIcon, PlayIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import { call, runsNow, type Task, useRuns } from '@/core/store';
import { show } from '@/shell/nav';
import { closeTaskModal } from '@/shell/task-modal';
import { Button } from '@/ui/button';

import { failureText, runAction, runActionLabel, type TaskLike } from './run-action';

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
export async function dispatchOrOpen(task: TaskLike): Promise<void> {
  const action = runAction(runsNow(), task);
  if (action.kind === 'open') return openRun(action.run);
  if (action.kind === 'none') return;
  const key = `${task.project}/${task.id}`;
  if (starting.has(key)) return;
  starting.add(key);
  try {
    const run = await call('run.start', { project: task.project, task: task.id });
    openRun(run.id);
  } finally {
    starting.delete(key);
  }
}

/** The task's Dispatch (or Open run) button, with the core's error beside it on failure. */
export function DispatchButton({ task }: { task: Task }) {
  const runs = useRuns();
  const action = runAction(runs, task);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => setError(null), [task.id]);
  if (action.kind === 'none') return null;
  const go = async () => {
    setError(null);
    setBusy(true);
    try {
      await dispatchOrOpen(task);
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
      <Button
        size="xs"
        variant={action.kind === 'open' ? 'secondary' : 'default'}
        disabled={busy}
        onClick={() => void go()}
      >
        {action.kind === 'open' ? <ArrowUpRightIcon /> : <PlayIcon />}
        {runActionLabel(action)}
      </Button>
    </>
  );
}
