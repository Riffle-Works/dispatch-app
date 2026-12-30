// node --test web/src/components/work-state.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { taskState, WORK, workState } from './work-state.ts';

test('a run is in one of four states, or none once it is over', () => {
  assert.equal(workState({ state: 'fixing' }), 'working');
  assert.equal(workState({ state: 'pr-open' }), 'ready');
  assert.equal(workState({ state: 'checks-failed' }), 'failed');
  assert.equal(workState({ state: 'landed' }), null);
  assert.equal(workState({ state: 'constructor' }), null);
  assert.equal(workState(undefined), null);
});

test('an ask of yours comes before what the run is doing', () => {
  assert.equal(workState({ state: 'working' }, true), 'needs');
});

test("a task goes by its newest run, so one that failed and was tried again isn't failed", () => {
  const runs = [
    { task: 't', state: 'working', createdAtMs: 2 },
    { task: 't', state: 'failed', createdAtMs: 1 },
    { task: 'u', state: 'ready', createdAtMs: 3 },
  ];
  assert.equal(taskState(runs, 't'), 'working');
  assert.equal(taskState(runs, 'none'), null);
});

test('every state has a glyph of its own, not only a colour', () => {
  assert.equal(new Set(Object.values(WORK).map((w) => w.icon)).size, 4);
});
