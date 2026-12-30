// What a piece of work is doing now, in the four states that have a colour:
// it needs you, it is being worked on, it is ready to land, or it failed. Each
// has its own glyph too, so the colour is never the only sign. Pure, for
// `node --test`.
import { CircleAlertIcon, LoaderCircleIcon, type LucideIcon, PlaneLandingIcon, ShieldQuestionIcon } from 'lucide-react';

export type WorkState = 'needs' | 'working' | 'ready' | 'failed';

const OF_RUN: Record<string, WorkState> = {
  starting: 'working',
  working: 'working',
  fixing: 'working',
  waiting: 'working',
  checking: 'working',
  reviewing: 'working',
  ready: 'ready',
  'pr-open': 'ready',
  failed: 'failed',
  'checks-failed': 'failed',
};

/** A run's state; null once it landed or was dropped. `asks`: it waits on an answer of yours. */
export function workState(run: { state: string } | undefined, asks = false): WorkState | null {
  if (asks) return 'needs';
  return (run && Object.hasOwn(OF_RUN, run.state) && OF_RUN[run.state]) || null;
}

/** The state of a task's newest run. */
export function taskState(
  runs: readonly { task: string; state: string; createdAtMs: number }[],
  task: string,
  asks = false
): WorkState | null {
  let newest: (typeof runs)[number] | undefined;
  for (const r of runs) if (r.task === task && (!newest || r.createdAtMs >= newest.createdAtMs)) newest = r;
  return workState(newest, asks);
}

export const WORK: Record<WorkState, { icon: LucideIcon; says: string; ink: string; band: string; chip: string }> = {
  needs: {
    icon: ShieldQuestionIcon,
    says: 'Needs you',
    ink: 'text-state-waiting',
    band: 'bg-state-waiting-tint text-state-waiting-ink',
    chip: 'bg-state-waiting-tint border-state-waiting-edge',
  },
  working: {
    icon: LoaderCircleIcon,
    says: 'Working',
    ink: 'text-state-working',
    band: 'bg-state-working-tint text-state-working-ink',
    chip: 'bg-state-working-tint border-state-working-edge',
  },
  ready: {
    icon: PlaneLandingIcon,
    says: 'Ready to land',
    ink: 'text-state-review',
    band: 'bg-state-review-tint text-state-review-ink',
    chip: 'bg-state-review-tint border-state-review-edge',
  },
  failed: {
    icon: CircleAlertIcon,
    says: 'Failed',
    ink: 'text-state-failed',
    band: 'bg-state-failed-tint text-state-failed-ink',
    chip: 'bg-state-failed-tint border-state-failed-edge',
  },
};
