import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

import { copied, OUTPUT_PATH, SOURCE_PATH } from '../scripts/links';
import type { Project, Task } from '../src/core';
import {
  itemOf,
  linkable,
  pieces,
  routeOf,
  targetOf,
  typed,
  wordsOf,
} from '../src/linked';
import { fold, linkTo, unfold } from '../src/links.gen';
import type { ProjectTasks } from '../src/tasks';

const task = (
  project: string,
  id: string,
  title: string,
  key: string | null = null,
  kind = 'task'
): Task => ({
  project,
  id,
  key,
  fields: { title, kind, status: 'todo' },
});
const board = (id: string, name: string, tasks: Task[]): ProjectTasks => ({
  project: { id, name } as Project,
  statuses: [],
  tasks,
});
const known = linkable([
  board('p-1', 'web', [
    task('p-1', 't-1', 'Fix login', 'WEB-4'),
    task('p-1', 't-2', 'Sell gift cards to everyone who asks', 'APP-1'),
    task('p-1', 'e-1', 'Beta', null, 'milestone'),
  ]),
  board('p-2', 'api', [task('p-2', 't-3', 'Rate limits', 'APP-1')]),
]);

describe('links in a message', () => {
  test('the copy of the Mac’s rules is current', () => {
    // Out of date? `bun run links`.
    expect(readFileSync(OUTPUT_PATH, 'utf8')).toBe(
      copied(readFileSync(SOURCE_PATH, 'utf8'))
    );
  });

  test('each is called what it is called now', () => {
    const said = pieces(
      `Move ${linkTo('Old name', 'dispatch:task/p-1/t-1')} to ${linkTo('Beta', 'dispatch:task/p-1/e-1')}.`,
      known
    );
    expect(said.map((p) => (typeof p === 'string' ? p : p.words))).toEqual([
      'Move ',
      'WEB-4 · Fix login',
      ' to ',
      'Beta',
      '.',
    ]);
  });

  test('another Mac’s project id still finds the item here', () => {
    const [piece] = pieces(linkTo('Fix', 'dispatch:task/p-9/t-1'), known);
    expect(piece).toMatchObject({ href: 'dispatch:task/p-1/t-1' });
  });

  test('one that is not here keeps its words', () => {
    const [piece] = pieces(linkTo('Gone', 'dispatch:task/p-1/t-9'), known);
    expect(piece).toMatchObject({ words: 'Gone', item: undefined });
  });

  test('a key alone links, unless two projects share it', () => {
    const said = pieces('WEB-4 blocks APP-1, not XWEB-4 or WEB-40', known);
    expect(said).toHaveLength(2);
    expect(said[0]).toMatchObject({ words: 'WEB-4' });
    expect(said[1]).toBe(' blocks APP-1, not XWEB-4 or WEB-40');
  });

  test('the key a task had before it moved still finds it', () => {
    const moved = task('p-2', 't-7', 'Empty cart', 'API-3');
    moved.fields.movedFrom = ['WEB-2'];
    const [piece] = pieces('WEB-2', linkable([board('p-2', 'api', [moved])]));
    expect(piece).toMatchObject({ words: 'WEB-2', href: 'dispatch:task/p-2/t-7' });
  });

  test('an archived task still has a name', () => {
    const old = task('p-1', 't-5', 'Old', 'WEB-9');
    old.fields.archivedAt = '2026-12-01';
    expect(wordsOf(itemOf(old)!)).toBe('WEB-9 · Old');
  });
});

describe('where a tap goes', () => {
  const to = (href: string, kind?: 'milestone' | 'initiative') =>
    routeOf(targetOf(href)!, kind).pathname;

  test('each kind has its screen', () => {
    expect(to('dispatch:task/p-1/t-1')).toBe('/task/[id]');
    expect(to('dispatch:task/p-1/e-1', 'milestone')).toBe('/milestone/[id]');
    expect(to('dispatch:task/p-1/e-2', 'initiative')).toBe('/task/[id]');
    expect(to('dispatch:project/p-1')).toBe('/board');
    expect(to('dispatch:run/r-1')).toBe('/run/[id]');
  });

  test('anything else goes nowhere', () => {
    for (const href of [
      'https://example.com',
      'dispatch:task/p-1',
      'dispatch:task/p-1/t-1/x',
      'dispatch:session/s-1',
      'dispatch:run/',
    ])
      expect(targetOf(href)).toBeNull();
  });
});

describe('typing in a box with links', () => {
  const link = linkTo('Beta', 'dispatch:task/p-1/e-1');

  test('typing around a link keeps it', () => {
    const box = unfold(`a ${link} b`);
    const before = typed(box, 'aa Beta b', 1);
    expect(fold(before)).toBe(`aa ${link} b`);
    expect(before.caret).toBe(2);
    expect(fold(typed(box, 'a Beta bc', 8))).toBe(`a ${link} bc`);
  });

  test('a caret already reported moved keeps the links', () => {
    const next = typed(unfold(`a ${link} b`), 'ax Beta b', 2);
    expect(fold(next)).toBe(`ax ${link} b`);
  });

  test('backspace after a link takes all of it', () => {
    const next = typed(unfold(`a ${link} b`), 'a Bet b', 6);
    expect(next).toEqual({ text: 'a  b', marks: [], caret: 2 });
  });

  test('a word changed inside one unlinks it', () => {
    expect(fold(typed(unfold(link), 'Bxeta', 1))).toBe('Bxeta');
  });
});
