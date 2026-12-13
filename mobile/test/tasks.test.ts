import { describe, expect, test } from 'bun:test';

import type { Project, Run, StatusDef, Task } from '../src/core';
import {
  statusChip,
  statusLabel,
  statusTone,
  statusType,
} from '../src/statuses';
import {
  byProject,
  canStart,
  draftFromParams,
  openTasks,
  priorityRank,
  type ProjectTasks,
  runsOf,
  taskFromText,
  taskName,
} from '../src/tasks';

describe('a task from typed text', () => {
  test('takes the first line as the title and the rest as the description', () => {
    expect(
      taskFromText('Fix the flaky merge-queue test\n\nIt fails one run in ten.')
    ).toEqual({
      ok: true,
      input: {
        title: 'Fix the flaky merge-queue test',
        description: 'It fails one run in ten.',
      },
    });
  });

  test('sends no description for a one-line task', () => {
    expect(taskFromText('  Rename the Mac tab  \n\n')).toEqual({
      ok: true,
      input: { title: 'Rename the Mac tab' },
    });
  });

  test('skips leading blank lines and a note heading or bullet', () => {
    const result = taskFromText('\n\n# Upgrade Expo\n- check the camera');
    expect(result).toEqual({
      ok: true,
      input: { title: 'Upgrade Expo', description: '- check the camera' },
    });
    expect(taskFromText('• Tidy the run log')).toEqual({
      ok: true,
      input: { title: 'Tidy the run log' },
    });
  });

  test('cuts a long first line at a word and keeps it whole below', () => {
    const line = `Make the ${'very '.repeat(40)}long title fit`;
    const result = taskFromText(`${line}\nmore`);
    if (!result.ok) throw new Error(result.error);
    expect(result.input.title.length).toBeLessThanOrEqual(120);
    expect(result.input.title.endsWith('very…')).toBe(true);
    expect(result.input.description).toBe(`${line}\n\nmore`);
  });

  test('refuses nothing but whitespace', () => {
    expect(taskFromText(' \n\t\n')).toEqual({
      ok: false,
      error: 'Write what the task is first.',
    });
  });

  test('reads Windows and old Mac line endings', () => {
    expect(taskFromText('Title\r\nBody\rMore')).toEqual({
      ok: true,
      input: { title: 'Title', description: 'Body\nMore' },
    });
  });
});

describe('the New task form from a link', () => {
  test('puts a shared page title first and its address below', () => {
    expect(
      draftFromParams({
        title: 'Checkout crashes on Safari',
        url: 'https://example.com/bug/12',
      })
    ).toBe('Checkout crashes on Safari\n\nhttps://example.com/bug/12');
  });

  test('takes plain shared text, and drops a repeated part', () => {
    expect(draftFromParams({ text: 'Look at this' })).toBe('Look at this');
    expect(
      draftFromParams({ text: 'https://a.example', url: 'https://a.example' })
    ).toBe('https://a.example');
  });

  test('ignores repeated params and anything it does not know', () => {
    expect(draftFromParams({ text: ['a', 'b'], dispatch: 'now' })).toBe('');
  });

  test('keeps what a link may fill in to a readable draft', () => {
    expect(draftFromParams({ text: 'x'.repeat(10_000) }).length).toBe(4000);
  });
});

describe('the Tasks tab', () => {
  const statuses: StatusDef[] = [
    { name: 'Todo', type: 'unstarted' },
    { name: 'Doing', type: 'started' },
    { name: 'Done', type: 'completed' },
    { name: 'Dropped', type: 'canceled' },
  ];
  const one: Project = { id: 'p1', name: 'App', path: '/app' };
  const two: Project = { id: 'p2', name: 'Site', path: '/site' };

  function task(
    project: string,
    id: string,
    fields: Record<string, unknown> = {},
    key: string | null = null
  ): Task {
    return {
      project,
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

  const lists: ProjectTasks[] = [
    {
      project: one,
      statuses,
      tasks: [
        task('p1', 'a', { priority: 'low' }, 'APP-1'),
        task('p1', 'b', { priority: 'urgent' }, 'APP-2'),
        task('p1', 'done', { status: 'Done' }),
        task('p1', 'gone', { status: 'Dropped' }),
        task('p1', 'm', { kind: 'milestone' }),
        task('p1', 'old', { archivedAt: '2026-11-01T00:00:00Z' }),
      ],
    },
    {
      project: two,
      statuses,
      tasks: [
        task('p2', 'c', { status: 'Doing', updated: '2026-12-01T00:00:00Z' }),
        task('p2', 'd'),
      ],
    },
  ];

  test('lists open work only, most urgent then newest first', () => {
    expect(openTasks(lists).map((r) => r.id)).toEqual(['b', 'a', 'c', 'd']);
  });

  test('narrows to one project', () => {
    expect(openTasks(lists, 'p2').map((r) => r.id)).toEqual(['c', 'd']);
  });

  test('reads a row from the fields, with its key and project name', () => {
    expect(openTasks(lists, 'p1')[0]).toEqual({
      project: 'p1',
      projectName: 'App',
      id: 'b',
      key: 'APP-2',
      title: 'Task b',
      status: 'Todo',
      priority: 'urgent',
      updated: '2026-11-30T00:00:00Z',
    });
  });

  test('groups rows by project in project order', () => {
    const sections = byProject(openTasks(lists), [one, two]);
    expect(sections.map((s) => [s.title, s.data.map((r) => r.id)])).toEqual([
      ['App', ['b', 'a']],
      ['Site', ['c', 'd']],
    ]);
    expect(byProject([], [one])).toEqual([]);
  });

  test('names a task by its key, else its title, never its id', () => {
    expect(taskName(task('p1', 't-1a2b', {}, 'APP-9'))).toBe('APP-9');
    expect(taskName(task('p1', 't-1a2b', { title: 'Fix login' }))).toBe(
      'Fix login'
    );
    expect(taskName(task('p1', 't-1a2b', { title: '  ' }))).toBe('Task');
  });

  test('lists a task own runs, newest first', () => {
    const runs = [
      run('r1', 'p1', 'a', 'landed', 1),
      run('r2', 'p1', 'a', 'failed', 3),
      run('r3', 'p1', 'b', 'working', 2),
      run('r4', 'p2', 'a', 'working', 4),
    ];
    expect(runsOf(runs, 'p1', 'a').map((r) => r.id)).toEqual(['r2', 'r1']);
  });

  test('offers Start only for open work with no live run', () => {
    expect(canStart('Todo', statuses, [])).toBe(true);
    expect(canStart('Done', statuses, [])).toBe(false);
    const live = run('r', 'p1', 'a', 'working', 1);
    const failed = run('r', 'p1', 'a', 'failed', 1);
    expect(canStart('Todo', statuses, [live])).toBe(false);
    expect(canStart('Todo', statuses, [failed])).toBe(true);
  });

  test('ranks unknown priorities with none', () => {
    expect(priorityRank('urgent')).toBe(0);
    expect(priorityRank('weird')).toBe(priorityRank('none'));
  });
});

describe('a status', () => {
  const statuses: StatusDef[] = [{ name: 'Inbox', type: 'triage' }];

  test('reads as words', () => {
    expect(statusLabel('in-progress')).toBe('In progress');
    expect(statusLabel('In Review')).toBe('In Review');
  });

  test('takes its colour from its type, or the built-in pipeline', () => {
    expect(statusChip('Inbox', statuses)).toEqual({
      label: 'Inbox',
      tone: 'amber',
    });
    expect(statusTone('working', [])).toBe('blue');
    expect(statusTone('review', [])).toBe('green');
    expect(statusTone('landed', [])).toBe('gray');
    expect(statusType('unheard-of', [])).toBe('backlog');
  });
});

function run(
  id: string,
  project: string,
  task: string,
  state: Run['state'],
  at: number
): Run {
  return {
    id,
    project,
    task,
    agent: 'claude',
    state,
    costUsd: 0,
    turns: 0,
    createdAtMs: at,
    updatedAtMs: at,
  };
}
