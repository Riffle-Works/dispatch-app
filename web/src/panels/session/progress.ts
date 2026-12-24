// What the session's progress sections say. Pure, so `progress.test.mjs`
// runs on Node.
import type { CoreMethods } from '../../core/methods.gen';

export type Step = CoreMethods['session.plan']['result']['steps'][number];
export type Pull = NonNullable<CoreMethods['session.pull']['result']['pull']>;
export type Check = Pull['checks'][number];

export const doneCount = (steps: Pick<Step, 'state'>[]) => steps.filter((s) => s.state === 'done').length;

/** A pull request's checks in a few words, and how they stand. */
export function checksSay(checks: Pick<Check, 'state'>[]): { state: Check['state']; text: string } {
  const n = (s: Check['state']) => checks.filter((c) => c.state === s).length;
  const of = (k: number, what: string) => `${k} ${k === 1 ? 'check' : 'checks'} ${what}`;
  if (n('failed') > 0) return { state: 'failed', text: of(n('failed'), "didn't pass") };
  if (n('running') > 0) return { state: 'running', text: of(n('running'), 'running') };
  if (n('passed') > 0) return { state: 'passed', text: of(n('passed'), 'passed') };
  return { state: 'other', text: checks.length === 0 ? 'No checks' : 'Checks skipped' };
}

/** What stands between a pull request and its merge, when it is not a check. */
export function pullSays(p: Pick<Pull, 'state' | 'draft' | 'conflicts' | 'review'>): string | null {
  if (p.state !== 'open') return p.state === 'merged' ? 'Merged' : 'Closed';
  if (p.conflicts) return 'Conflicts';
  if (p.draft) return 'Draft';
  if (p.review === 'changes_requested') return 'Changes requested';
  if (p.review === 'review_required') return 'Needs review';
  if (p.review === 'approved') return 'Approved';
  return null;
}

/** How long until the pull request is read again: soon while checks run. */
export const pullEvery = (p: Pick<Pull, 'state' | 'checks'> | null | undefined): number =>
  p?.state === 'open' && p.checks.some((c) => c.state === 'running') ? 20_000 : 120_000;
