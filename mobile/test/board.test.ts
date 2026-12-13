import { describe, expect, test } from 'bun:test';

import { boardColumns, firstColumn } from '../src/board';
import type { StatusDef, Task } from '../src/core';

const statuses: StatusDef[] = [
  { name: 'Backlog', type: 'backlog' },
  { name: 'Todo', type: 'unstarted' },
  { name: 'In Progress', type: 'started' },
  { name: 'Done', type: 'completed' },
];

function task(
  id: string,
  fields: Record<string, unknown> = {},
  key: string | null = null
): Task {
  return {
    project: 'p',
    id,
    key,
    fields: {
      title: `Task ${id}`,
      status: 'Todo',
      kind: 'task',
      priority: 'none',
      updated: '2026-11-30T00:00:00Z',
      ...fields,
    },
  };
}

describe('the board', () => {
  test('has a column per status in the project order, empty ones too', () => {
    const columns = boardColumns([task('a')], statuses);
    expect(columns.map((c) => c.label)).toEqual([
      'Backlog',
      'Todo',
      'In Progress',
      'Done',
    ]);
    expect(columns.map((c) => c.cards.length)).toEqual([0, 1, 0, 0]);
  });

  test('follows each status position over the listed order', () => {
    const columns = boardColumns(
      [],
      [
        { name: 'b', type: 'started', position: 1 },
        { name: 'a', type: 'unstarted', position: 0 },
      ]
    );
    expect(columns.map((c) => c.status)).toEqual(['a', 'b']);
  });

  test('puts a status the project no longer lists last', () => {
    const columns = boardColumns([task('a', { status: 'odd-one' })], statuses);
    expect(columns.at(-1)).toMatchObject({ label: 'Odd one', tone: 'gray' });
  });

  test('shows no containers and no archived tasks', () => {
    const columns = boardColumns(
      [
        task('m', { kind: 'milestone' }),
        task('old', { archivedAt: '2026-11-01T00:00:00Z' }),
        task('a', { priority: 'high' }, 'DIS-4'),
      ],
      statuses
    );
    expect(columns.flatMap((c) => c.cards.map((k) => k.detail))).toEqual([
      'DIS-4 · High',
    ]);
  });

  test('orders open work by priority and done work newest first', () => {
    const columns = boardColumns(
      [
        task('low', { priority: 'low' }),
        task('urgent', { priority: 'urgent' }),
        task('older', { status: 'Done', priority: 'urgent' }),
        task('newer', { status: 'Done', updated: '2026-12-01T00:00:00Z' }),
      ],
      statuses
    );
    expect(columns.map((c) => c.cards.map((k) => k.id))).toEqual([
      [],
      ['urgent', 'low'],
      [],
      ['newer', 'older'],
    ]);
  });

  test('caps a done column and counts the rest', () => {
    const done = [1, 2, 3].map((n) =>
      task(`d${n}`, { status: 'Done', updated: `2026-11-0${n}T00:00:00Z` })
    );
    const column = boardColumns(done, statuses, 2).at(-1);
    expect(column?.cards.map((k) => k.id)).toEqual(['d3', 'd2']);
    expect(column?.more).toBe(1);
    expect(column?.done).toBe(true);
  });

  test('colours a status by its type', () => {
    const tones = boardColumns([], statuses).map((c) => c.tone);
    expect(tones).toEqual(['gray', 'gray', 'blue', 'gray']);
  });

  test('opens on work under way, else the first with cards', () => {
    const working = boardColumns(
      [task('a'), task('b', { status: 'In Progress' })],
      statuses
    );
    expect(firstColumn(working, statuses)?.status).toBe('In Progress');
    expect(
      firstColumn(boardColumns([task('a')], statuses), statuses)?.status
    ).toBe('Todo');
    expect(firstColumn(boardColumns([], statuses), statuses)?.status).toBe(
      'Backlog'
    );
    expect(firstColumn([], statuses)).toBeUndefined();
  });
});
