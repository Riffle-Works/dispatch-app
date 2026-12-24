// node --test web/src/panels/projects/places.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { openByPlace } from './places.ts';

const task = (id, fields = {}) => ({ id, project: 'p', fields });
const ids = (m) => Object.fromEntries([...m].map(([k, v]) => [String(k), v.map((t) => t.id)]));

test('tasks sit under their milestone, else their project, else nothing', () => {
  const tasks = [
    task('proj', { kind: 'project' }),
    task('in', { kind: 'milestone', parent: 'proj' }),
    task('loose', { kind: 'milestone' }),
    task('a', { parent: 'in' }),
    task('b', { parent: 'loose' }),
    task('c', { parent: 'proj' }),
    task('d'),
    task('sub', { parent: 'b' }),
  ];
  assert.deepEqual(ids(openByPlace(tasks)), { in: ['a'], loose: ['b', 'sub'], proj: ['c'], null: ['d'] });
});

test('finished tasks are left out', () => {
  const tasks = [task('a', { status: 'done' }), task('b', { status: 'canceled' }), task('c', { status: 'ready' })];
  assert.deepEqual(ids(openByPlace(tasks)), { null: ['c'] });
});
