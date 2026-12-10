// node --test web/src/components/followups-model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ago, failure, groupsOf, openCount, stateNow, tomorrowMorning } from './followups-model.ts';

const f = (id, more = {}) => ({ id, title: id, state: 'open', createdMs: 0, ...more });

test('a snooze that has ended reads as open, and counts', () => {
  assert.equal(stateNow(f('a', { state: 'snoozed', snoozedUntilMs: 100 }), 99), 'snoozed');
  assert.equal(stateNow(f('a', { state: 'snoozed', snoozedUntilMs: 100 }), 100), 'open');
  const list = [f('a'), f('b', { state: 'done' }), f('c', { state: 'snoozed', snoozedUntilMs: 50 })];
  assert.equal(openCount(list, 10), 1);
  assert.equal(openCount(list, 60), 2);
  assert.equal(openCount([], 0), undefined);
});

test('groups put live sessions first, then the newest', () => {
  const sessions = new Map([
    ['t1', { state: 'ended' }],
    ['t2', { state: 'working' }],
  ]);
  const items = [f('x', { session: 't1', createdMs: 9 }), f('y', { session: 't2', createdMs: 1 }), f('z', { createdMs: 5 })];
  const groups = groupsOf(items, sessions);
  assert.deepEqual(groups.map((g) => g.key), ['t2', 't1', '']);
  assert.equal(groups[2].session, null);
});

test('snoozes end at nine tomorrow; ages are short', () => {
  const at = new Date(2026, 11, 9, 22, 30);
  const t = new Date(tomorrowMorning(at));
  assert.deepEqual([t.getDate(), t.getHours(), t.getMinutes()], [10, 9, 0]);
  assert.equal(ago(0, 30_000), 'now');
  assert.equal(ago(0, 3 * 3600_000), '3h');
  assert.equal(ago(0, 2 * 86400_000), '2d');
});

test('a failed action says what failed and the core\'s words', () => {
  const refusal = JSON.stringify({ kind: 'conflict', message: 'already tied to task `t-1`', hint: 'Open the task' });
  assert.equal(failure("Couldn't make the task", refusal), "Couldn't make the task: already tied to task `t-1`. Open the task");
  assert.equal(failure('Failed', new Error('`dispatch.call`: core is down')), 'Failed: core is down');
  assert.equal(failure('Failed', ''), 'Failed');
});
