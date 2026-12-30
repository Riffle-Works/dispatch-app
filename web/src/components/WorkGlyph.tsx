// A state's glyph in its colour, and what a task's work is doing now.
import { isAsk } from '@/components/asks';
import { type Run, useCore } from '@/core/store';
import { cn } from '@/lib/utils';

import { taskState, WORK, type WorkState } from './work-state';

const none: Run[] = [];

export function WorkGlyph({ state, className }: { state: WorkState; className?: string }) {
  const { icon: Icon, ink } = WORK[state];
  return <Icon aria-hidden className={cn('size-3.5 shrink-0', ink, className)} />;
}

/** What the task's newest run is doing, or that it waits on you; null when nothing is going on. */
export const useTaskState = (task: string | null | undefined): WorkState | null =>
  useCore((s) =>
    task
      ? taskState((s.lists.runs ?? none) as Run[], task, s.overseer.items.some((i) => i.task === task && isAsk(i)))
      : null
  );
