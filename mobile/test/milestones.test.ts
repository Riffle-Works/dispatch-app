import { describe, expect, test } from 'bun:test';

import type { Container, MilestoneChild } from '../src/core';
import {
  byStanding,
  byWave,
  daysText,
  doneFraction,
  milestonesOf,
  phaseChip,
  progressLine,
  reasonsText,
  standingChip,
} from '../src/milestones';

function milestone(
  over: Partial<Container> & {
    standing?: Container['assessment']['status'];
    daysLeft?: number | null;
    done?: [number, number];
    reasons?: string[];
  } = {}
): Container {
  const { standing, daysLeft, done, reasons, ...rest } = over;
  const [completed, scope] = done ?? [0, 0];
  return {
    id: 't-m1',
    kind: 'milestone',
    title: 'Ship',
    status: 'In Progress',
    state: 'started',
    assessment: {
      status: standing ?? 'on_track',
      daysLeft: daysLeft ?? null,
      reasons: reasons ?? [],
      progress: { scope, completed, open: scope - completed },
    },
    ...rest,
  };
}

const child = (
  id: string,
  wave: number,
  phase: string,
  run?: string
): MilestoneChild => ({
  id,
  title: id,
  status: 'todo',
  wave,
  phase,
  ...(run === undefined ? {} : { run }),
});

describe('a milestone on the phone', () => {
  test('reads its standing as a chip', () => {
    expect(standingChip(milestone({ standing: 'overdue' }))).toEqual({
      label: 'Overdue',
      tone: 'red',
    });
    expect(standingChip(milestone({ standing: 'at_risk' })).tone).toBe(
      'amber'
    );
    expect(standingChip(milestone({ standing: 'complete' })).label).toBe(
      'Done'
    );
  });

  test('says how much is done and the days left', () => {
    expect(progressLine(milestone({ done: [3, 8], daysLeft: 4 }))).toBe(
      '3 of 8 done · 4 days left'
    );
    expect(progressLine(milestone({ done: [0, 0] }))).toBe('0 of 0 done');
    expect(daysText(1)).toBe('1 day left');
    expect(daysText(0)).toBe('Due today');
    expect(daysText(-2)).toBe('2 days over');
    expect(daysText(null)).toBeNull();
    expect(doneFraction(milestone({ done: [3, 4] }))).toBe(0.75);
    expect(doneFraction(milestone({ done: [0, 0] }))).toBe(0);
  });

  test('says why it is at risk, leaving codes it does not know out', () => {
    expect(reasonsText(milestone({ reasons: ['stalled', 'new_one'] }))).toBe(
      'Nothing moved lately'
    );
    expect(reasonsText(milestone({ reasons: ['new_one'] }))).toBeNull();
  });

  test('lists what needs a look first, soonest due first', () => {
    const rows = [
      milestone({ id: 'done', standing: 'complete' }),
      milestone({ id: 'later', daysLeft: 20 }),
      milestone({ id: 'soon', daysLeft: 2 }),
      milestone({ id: 'late', standing: 'overdue', daysLeft: -1 }),
      milestone({ id: 'risk', standing: 'at_risk', daysLeft: 3 }),
    ];
    expect(rows.sort(byStanding).map((m) => m.id)).toEqual([
      'late',
      'risk',
      'soon',
      'later',
      'done',
    ]);
  });

  test('keeps only a project’s milestones, cancelled ones left out', () => {
    const rows = milestonesOf(
      [
        milestone({ id: 'a' }),
        milestone({ id: 'b', kind: 'project' }),
        milestone({ id: 'c', state: 'canceled' }),
      ],
      { id: 'p-1', name: 'App' }
    );
    expect(rows.map((m) => [m.id, m.project, m.projectName])).toEqual([
      ['a', 'p-1', 'App'],
    ]);
  });
});

describe('a milestone’s tasks', () => {
  test('group by wave, the first wave first', () => {
    const waves = byWave([
      child('c', 1, 'waiting'),
      child('a', 0, 'done'),
      child('b', 0, 'working', 'r-1'),
    ]);
    expect(waves.map((w) => [w.wave, w.children.map((c) => c.id)])).toEqual([
      [0, ['a', 'b']],
      [1, ['c']],
    ]);
  });

  test('read their phase as a chip', () => {
    expect(phaseChip({ phase: 'waiting' })).toEqual({
      label: 'Not started',
      tone: 'gray',
    });
    expect(phaseChip({ phase: 'waiting', run: 'r-1' }).tone).toBe('amber');
    expect(phaseChip({ phase: 'working', run: 'r-1' }).tone).toBe('blue');
    expect(phaseChip({ phase: 'failed', run: 'r-1' }).tone).toBe('red');
    expect(phaseChip({ phase: 'Done' }).label).toBe('Done');
    expect(phaseChip({ phase: 'in_review' })).toEqual({
      label: 'In review',
      tone: 'gray',
    });
  });
});
