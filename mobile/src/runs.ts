import type { CoreEvent, Run, RunState, SecurityPass } from './core';
import type { Tone } from './theme';

// A run's state in words and colours, from the core's state words. Pure, so
// the rules are tested without a screen.

const LIVE: ReadonlySet<RunState> = new Set([
  'starting',
  'working',
  'fixing',
  'waiting',
  'checking',
  'reviewing',
]);

export const isLive = (run: Run): boolean => LIVE.has(run.state);

/** What can be stopped: a run with an agent or its checks still going. */
export const canStop = isLive;

/** Done working and waiting on a person: ready to merge, a pull request
 *  open, or checks that failed. The review queue. */
export const awaitsReview = (run: Run): boolean =>
  run.state === 'ready' ||
  run.state === 'pr-open' ||
  run.state === 'checks-failed';

/** Settled for good, so its row can fade: merged, closed or stopped. A
 *  failed run still wants a look, so it stays in full ink. */
export const isSettled = (run: Run): boolean =>
  run.state === 'landed' || run.state === 'closed' || run.state === 'stopped';

/** Whether Merge applies: ready with no pull request, or one that is open. */
export const canMerge = (run: Run): boolean =>
  run.state === 'ready' || run.state === 'pr-open';

export function stateText(run: Run): string {
  switch (run.state) {
    case 'starting':
      return 'Starting';
    case 'working':
      return 'Working';
    case 'fixing':
      return 'Fixing what was sent back';
    case 'waiting':
      return 'Waiting for you';
    case 'checking':
      return 'Running checks';
    case 'reviewing':
      return 'Being reviewed';
    case 'checks-failed':
      return 'Checks failed';
    case 'ready':
      return 'Ready to merge';
    case 'pr-open':
      return run.pr === undefined || run.pr === null
        ? 'Pull request open'
        : `Pull request #${run.pr.number} open`;
    case 'landed':
      return 'Merged';
    case 'closed':
      return 'Closed without merging';
    case 'failed':
      return run.reason === undefined || run.reason === null
        ? 'Failed'
        : `Failed: ${run.reason}`;
    case 'stopped':
      return 'Stopped';
  }
}

/** Live runs first, then the newest. */
export function byRecency(a: Run, b: Run): number {
  const live = Number(isLive(b)) - Number(isLive(a));
  return live !== 0 ? live : b.updatedAtMs - a.updatedAtMs;
}

export interface RunStatus {
  label: string;
  tone: Tone;
}

/** A run's state as a one-word chip, in the desktop's status colours: amber
 *  waits on you, blue is live, green is ready to review, red failed, gray
 *  is over. */
export function runStatus(run: Run): RunStatus {
  switch (run.state) {
    case 'starting':
      return { label: 'Starting', tone: 'blue' };
    case 'working':
    case 'fixing':
    case 'checking':
    case 'reviewing':
      return { label: 'Live', tone: 'blue' };
    case 'waiting':
      return { label: 'Needs you', tone: 'amber' };
    case 'ready':
      return { label: 'Review', tone: 'green' };
    case 'pr-open':
      return { label: 'PR', tone: 'green' };
    case 'checks-failed':
      return { label: 'Checks', tone: 'red' };
    case 'landed':
      return { label: 'Merged', tone: 'gray' };
    case 'closed':
      return { label: 'Closed', tone: 'gray' };
    case 'failed':
      return { label: 'Failed', tone: 'red' };
    case 'stopped':
      return { label: 'Stopped', tone: 'gray' };
  }
}

/** A task's title from its fields, or its id when it has none. */
export function titleOf(fields: Record<string, unknown>, id: string): string {
  const title = fields.title;
  return typeof title === 'string' && title.trim() !== '' ? title : id;
}

/** High and critical findings of a run's finished security pass: what puts
 *  it in Needs you. */
export function securityIssues(run: Run): number {
  const pass = run.security;
  if (pass?.status !== 'done') return 0;
  return pass.findings.filter((f) => f.severity === 'critical' || f.severity === 'high').length;
}

/** A run as an event carries it, replacing the one with its id; or, for
 *  `run.security`, the run's pass. Same answer however often it is applied,
 *  as every screen reading the runs applies it. */
export function applyRunEvent(
  runs: readonly Run[],
  event: CoreEvent
): Run[] | undefined {
  if (event.type === 'run.security') {
    const id: unknown = event.run;
    const at = runs.findIndex((r) => r.id === id);
    if (at === -1) return runs as Run[];
    const next = runs.slice();
    next[at] = { ...runs[at]!, security: (event.security ?? null) as SecurityPass | null };
    return next;
  }
  const run = event.run;
  if (typeof run !== 'object' || run === null || typeof run.id !== 'string')
    return undefined;
  const at = runs.findIndex((r) => r.id === run.id);
  if (at === -1) return [run, ...runs];
  if (runs[at] === run) return runs as Run[];
  const next = runs.slice();
  next[at] = run;
  return next;
}
