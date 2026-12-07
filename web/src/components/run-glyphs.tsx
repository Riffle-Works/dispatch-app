// A run's state as a mark and a word, shared by the task page (its runs) and
// the run page (its header). States are the core's (`run.list`'s `state`).
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDotIcon,
  CircleIcon,
  CircleStopIcon,
  GitPullRequestIcon,
  HandIcon,
  LoaderCircleIcon,
  PlaneLandingIcon,
} from 'lucide-react';

import { cn } from '@/lib/utils';

/** States in which the agent is still at it. */
export const RUN_LIVE = new Set(['starting', 'working', 'checking', 'reviewing', 'fixing']);

/** States after which the run takes no more messages (the core refuses them). */
export const RUN_ENDED = new Set(['landed', 'merged', 'closed', 'failed', 'stopped', 'canceled', 'dropped']);

const WORDS: Record<string, string> = {
  starting: 'Starting',
  working: 'Working',
  fixing: 'Fixing',
  waiting: 'Waits on you',
  checking: 'Checking',
  'checks-failed': 'Checks failed',
  reviewing: 'In review',
  ready: 'Ready to land',
  'pr-open': 'PR open',
  landed: 'Landed',
  merged: 'Merged',
  closed: 'Closed',
  failed: 'Failed',
  stopped: 'Stopped',
};

export const runStateLabel = (s: string) => WORDS[s] ?? s;

const MARK: Record<string, { icon: typeof CircleIcon; tone: string }> = {
  starting: { icon: LoaderCircleIcon, tone: 'text-state-working' },
  working: { icon: LoaderCircleIcon, tone: 'text-state-working' },
  fixing: { icon: LoaderCircleIcon, tone: 'text-state-working' },
  checking: { icon: LoaderCircleIcon, tone: 'text-state-working' },
  reviewing: { icon: CircleDotIcon, tone: 'text-state-review' },
  waiting: { icon: HandIcon, tone: 'text-state-waiting' },
  ready: { icon: PlaneLandingIcon, tone: 'text-state-ready' },
  'pr-open': { icon: GitPullRequestIcon, tone: 'text-state-ready' },
  landed: { icon: CircleCheckIcon, tone: 'text-state-landing' },
  merged: { icon: CircleCheckIcon, tone: 'text-state-landing' },
  closed: { icon: CircleCheckIcon, tone: 'text-muted-foreground' },
  failed: { icon: CircleAlertIcon, tone: 'text-state-failed' },
  'checks-failed': { icon: CircleAlertIcon, tone: 'text-state-failed' },
  stopped: { icon: CircleStopIcon, tone: 'text-muted-foreground' },
};

export const runStateTone = (s: string) => MARK[s]?.tone ?? 'text-muted-foreground';

export function RunStateGlyph({ state, className }: { state: string; className?: string }) {
  const m = MARK[state] ?? { icon: CircleIcon, tone: 'text-muted-foreground' };
  const Icon = m.icon;
  return (
    <Icon aria-label={runStateLabel(state)} className={cn('size-3.5 shrink-0', m.tone, className)} strokeWidth={2} />
  );
}
