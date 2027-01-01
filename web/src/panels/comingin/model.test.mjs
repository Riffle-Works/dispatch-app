// node --test web/src/panels/comingin/model.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { iconOf, waiting } from './model.ts';

const item = (item, kind, atMs, task = null) => ({ item, kind, atMs, task, session: null, choices: [] });

test('what waits shows oldest first, so the sidebar lists the longest waiting', () => {
  const rows = waiting([item('b', 'question', 20, 't2'), item('a', 'gate', 10, 't1'), item('c', 'review', 30, 't3')]);
  assert.deepEqual(
    rows.map((r) => r.row.item),
    ['a', 'b', 'c']
  );
});

test('the same news about one task folds into one row, its newest, with a count', () => {
  const rows = waiting([item('a', 'question', 10, 't1'), item('b', 'question', 20, 't1'), item('c', 'gate', 15, 't1')]);
  assert.equal(rows.length, 2);
  const q = rows.find((r) => r.row.kind === 'question');
  assert.equal(q.count, 2);
  assert.equal(q.row.item, 'b');
});

test('a kind with no icon of its own still gets one', () => {
  assert.ok(iconOf('something-new').icon);
  assert.equal(iconOf('gate').tone, 'text-state-waiting');
});

test('two teammates asking for one agent stay two rows, each with its own answer', () => {
  const ask = (id, atMs) => ({ ...item(id, 'connection', atMs), session: 's-1' });
  const rows = waiting([ask('cn-1', 10), ask('cn-2', 20)]);
  assert.deepEqual(
    rows.map((r) => [r.row.item, r.count]),
    [
      ['cn-1', 1],
      ['cn-2', 1],
    ]
  );
});

test('actions the Overseer asks for from one session stay one row each', () => {
  const ask = (id, atMs) => ({ ...item(id, 'gate', atMs), session: 't1', gateType: 'overseer-action' });
  const rows = waiting([ask('m-1', 10), ask('m-2', 20)]);
  assert.deepEqual(
    rows.map((r) => [r.row.item, r.count]),
    [
      ['m-1', 1],
      ['m-2', 1],
    ]
  );
});
