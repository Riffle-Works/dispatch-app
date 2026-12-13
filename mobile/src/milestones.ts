import type { Container, MilestoneChild } from './core';
import type { Tone } from './theme';

// How the phone reads milestones: each one's standing as a chip, how much is
// done, the days left, and its tasks wave by wave with each one's phase. No
// React here; app/milestones.tsx and app/milestone/[id].tsx draw it.

/** A milestone with the project it is in. */
export type MilestoneRow = Container & { project: string; projectName: string };

type Standing = Container['assessment']['status'];

const STANDING: Record<Standing, { label: string; tone: Tone }> = {
  overdue: { label: 'Overdue', tone: 'red' },
  at_risk: { label: 'At risk', tone: 'amber' },
  on_track: { label: 'On track', tone: 'green' },
  unscheduled: { label: 'No date', tone: 'gray' },
  empty: { label: 'Empty', tone: 'gray' },
  complete: { label: 'Done', tone: 'gray' },
};

/** A milestone's standing as a chip: red overdue, amber at risk, green on
 *  track, gray for the rest. */
export const standingChip = (m: Pick<Container, 'assessment'>) =>
  STANDING[m.assessment.status];

/** "3 days left", "Due today", "2 days over"; null without a due date. */
export function daysText(daysLeft: number | null | undefined): string | null {
  if (daysLeft === null || daysLeft === undefined) return null;
  if (daysLeft === 0) return 'Due today';
  const n = Math.abs(daysLeft);
  const days = n === 1 ? '1 day' : `${n} days`;
  return daysLeft > 0 ? `${days} left` : `${days} over`;
}

/** How much is done, 0 to 1; an empty milestone is 0. */
export function doneFraction(m: Pick<Container, 'assessment'>): number {
  const { scope, completed } = m.assessment.progress;
  return scope <= 0 ? 0 : Math.min(1, Math.max(0, completed / scope));
}

/** One line under a milestone: "3 of 8 done · 4 days left". */
export function progressLine(m: Pick<Container, 'assessment'>): string {
  const { scope, completed } = m.assessment.progress;
  const days = daysText(m.assessment.daysLeft);
  return [`${completed} of ${scope} done`, days]
    .filter((part) => part !== null)
    .join(' · ');
}

const ORDER: Standing[] = [
  'overdue',
  'at_risk',
  'on_track',
  'unscheduled',
  'empty',
  'complete',
];

/** What needs a look first: overdue, at risk, then on track, each soonest
 *  due first; done milestones last. */
export function byStanding(a: Container, b: Container): number {
  const standing =
    ORDER.indexOf(a.assessment.status) - ORDER.indexOf(b.assessment.status);
  if (standing !== 0) return standing;
  const da = a.assessment.daysLeft ?? Number.POSITIVE_INFINITY;
  const db = b.assessment.daysLeft ?? Number.POSITIVE_INFINITY;
  if (da !== db) return da < db ? -1 : 1;
  return a.title.localeCompare(b.title);
}

/** The milestones among a project's containers, with the project named;
 *  cancelled ones are left out. */
export function milestonesOf(
  containers: readonly Container[],
  project: { id: string; name: string }
): MilestoneRow[] {
  return containers
    .filter((c) => c.kind === 'milestone' && c.state !== 'canceled')
    .map((c) => ({ ...c, project: project.id, projectName: project.name }));
}

const PHASE: Record<string, { label: string; tone: Tone }> = {
  starting: { label: 'Starting', tone: 'blue' },
  working: { label: 'Working', tone: 'blue' },
  fixing: { label: 'Fixing', tone: 'blue' },
  checking: { label: 'Checking', tone: 'blue' },
  reviewing: { label: 'Reviewing', tone: 'blue' },
  ready: { label: 'Review', tone: 'green' },
  'pr-open': { label: 'PR', tone: 'green' },
  'checks-failed': { label: 'Checks', tone: 'red' },
  failed: { label: 'Failed', tone: 'red' },
  stopped: { label: 'Stopped', tone: 'gray' },
  closed: { label: 'Closed', tone: 'gray' },
  landed: { label: 'Merged', tone: 'gray' },
  done: { label: 'Done', tone: 'gray' },
  completed: { label: 'Done', tone: 'gray' },
  canceled: { label: 'Dropped', tone: 'gray' },
  cancelled: { label: 'Dropped', tone: 'gray' },
};

/**
 * A task's phase as a chip. `waiting` means two things: with a run, the run
 * waits on you (amber); without one, nothing has started yet (gray).
 * A status the phone does not know reads as typed, in gray.
 */
export function phaseChip(child: Pick<MilestoneChild, 'phase' | 'run'>): {
  label: string;
  tone: Tone;
} {
  if (child.phase === 'waiting')
    return child.run === null || child.run === undefined
      ? { label: 'Not started', tone: 'gray' }
      : { label: 'Needs you', tone: 'amber' };
  const known = PHASE[child.phase.toLowerCase()];
  if (known !== undefined) return known;
  const words = child.phase.replace(/[-_]/g, ' ');
  return {
    label: words.charAt(0).toUpperCase() + words.slice(1),
    tone: 'gray',
  };
}

/** A milestone's tasks grouped by wave, the first wave first. */
export function byWave(
  children: readonly MilestoneChild[]
): { wave: number; children: MilestoneChild[] }[] {
  const waves = new Map<number, MilestoneChild[]>();
  for (const child of children)
    waves.set(child.wave, [...(waves.get(child.wave) ?? []), child]);
  return [...waves.entries()]
    .sort(([a], [b]) => a - b)
    .map(([wave, list]) => ({ wave, children: list }));
}

const REASON: Record<string, string> = {
  unassigned_open: 'Open tasks with nobody on them',
  stalled: 'Nothing moved lately',
  behind_pace: 'Behind pace',
};

/** Why a milestone is at risk or overdue, in words; null when nothing is
 *  wrong. A reason the phone does not know is left out. */
export function reasonsText(m: Pick<Container, 'assessment'>): string | null {
  const words = m.assessment.reasons
    .map((r) => REASON[r])
    .filter((w) => w !== undefined);
  return words.length === 0 ? null : words.join(' · ');
}
