// A milestone's Dispatch: the split button that runs `milestone.dispatch` (▾
// for context, and Stop while it runs), with the wave running and "N running ·
// M queued" beside it. The Graph's milestone cards and boxes and the
// milestone page's header use it, each reading progress through
// `useMilestoneProgress`.
import { SquareIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { call, useCoreEvent } from '@/core/store';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';

import { DispatchSplit } from './DispatchSplit';
import { dispatchedReport, milestoneButton, type MilestoneProgress, showsButton } from './milestone-dispatch';
import { failureText } from './run-action';

// Runs starting and ending and tasks closing move a dispatch on; the core sends no event of its own.
const MOVES_ON = ['run.changed', 'run.started', 'task.'];

/**
 * Each milestone's `milestone.progress`, read again (at most once a second) as runs and tasks
 * change. Keeps the last answers while the next ones come; `reload` reads at once.
 */
export function useMilestoneProgress(project: string | null | undefined, milestones: readonly string[]) {
  const [progress, setProgress] = useState<ReadonlyMap<string, MilestoneProgress>>(() => new Map());
  const [tick, setTick] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reload = useCallback(() => setTick((n) => n + 1), []);
  useCoreEvent(MOVES_ON, () => {
    if (timer.current !== null) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      reload();
    }, 1000);
  });
  useEffect(() => () => void (timer.current !== null && clearTimeout(timer.current)), []);
  const key = milestones.join('|');
  useEffect(() => {
    if (!project || key === '') {
      setProgress(new Map());
      return;
    }
    let live = true;
    const ids = key.split('|');
    void Promise.allSettled(ids.map((milestone) => call('milestone.progress', { project, milestone }))).then((got) => {
      if (!live) return;
      setProgress((was) => {
        const next = new Map<string, MilestoneProgress>();
        got.forEach((r, i) => {
          const kept = r.status === 'fulfilled' ? r.value : was.get(ids[i]);
          if (kept) next.set(ids[i], kept);
        });
        return next;
      });
    });
    return () => {
      live = false;
    };
  }, [project, key, tick]);
  return { progress, reload };
}

export function MilestoneDispatch({
  project,
  milestone,
  progress,
  onChanged,
  className,
  quiet,
}: {
  project: string;
  milestone: string;
  progress: MilestoneProgress | null | undefined;
  /** After a dispatch or a stop, so the caller reads progress again. */
  onChanged?: () => void;
  className?: string;
  /** As `DispatchSplit`'s. */
  quiet?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const button = milestoneButton(progress);
  if (!showsButton(button)) return null;
  const act = async (what: Promise<void>) => {
    setBusy(true);
    try {
      await what;
    } catch (e) {
      toast.error(failureText(e));
    } finally {
      setBusy(false);
      onChanged?.();
    }
  };
  const dispatch = (context?: string) =>
    act(
      (async () => {
        const extra = context?.trim();
        const r = await call('milestone.dispatch', extra ? { project, milestone, context: extra } : { project, milestone });
        const report = dispatchedReport(r);
        if (report.ok) toast.success(report.title);
        else toast.error(report.title, { description: report.description });
      })()
    );
  const stop = () =>
    act(
      (async () => {
        await call('milestone.stop', { project, milestone });
        toast.success('Stopped');
      })()
    );
  return (
    <span className={cn('flex min-w-0 items-center gap-2', className)}>
      {button.line && (
        <span title={button.line} className="text-muted-foreground min-w-0 truncate text-[11.5px] tabular-nums">
          {button.running} running · {button.queued} queued
        </span>
      )}
      <span className="ml-auto shrink-0">
        <DispatchSplit
          quiet={quiet}
          label="Dispatch"
          disabled={busy}
          canDispatch={button.canDispatch}
          onDispatch={(context) => void dispatch(context)}
          extra={
            button.canStop
              ? (close) => (
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => {
                      close();
                      void stop();
                    }}
                  >
                    <SquareIcon />
                    Stop
                  </Button>
                )
              : undefined
          }
        />
      </span>
    </span>
  );
}

/** The milestone page's header button: reads its own progress. */
export function MilestoneHeaderDispatch({ project, milestone }: { project: string; milestone: string }) {
  const { progress, reload } = useMilestoneProgress(project, [milestone]);
  return <MilestoneDispatch project={project} milestone={milestone} progress={progress.get(milestone)} onChanged={reload} />;
}
