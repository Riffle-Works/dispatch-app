// node --test web/src/panels/session/tasks.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { age, dotState } from './tasks.ts';

test('a task state reads as a session dot', () => {
  assert.equal(dotState('running'), 'working');
  assert.equal(dotState('failed'), 'error');
  assert.equal(dotState('completed'), 'done');
  assert.equal(dotState('stopped'), 'ended');
});

test('age is how long it ran, or has run so far', () => {
  const t0 = '2026-12-11T10:00:00.000Z';
  assert.equal(age({ state: 'completed', startedAt: t0, endedAt: '2026-12-11T10:00:40.000Z' }), '40s');
  assert.equal(age({ state: 'running', startedAt: t0 }, Date.parse('2026-12-11T10:03:00.000Z')), '3m');
  assert.equal(age({ state: 'running', startedAt: t0 }, Date.parse('2026-12-11T12:00:00.000Z')), '2h');
  assert.equal(age({ state: 'running' }), '');
});
