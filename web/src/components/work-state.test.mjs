// node --test web/src/components/work-state.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { failedNow, taskState, WORK, workState } from './work-state.ts';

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

test('a failed run is shown until its task is done or is tried again', () => {
  const tasks = [
    { id: 't-1', key: 'CORE-1', project: 'p', fields: { status: 'landed' } },
    { id: 't-2', key: 'CORE-2', project: 'p', fields: { status: 'ready' } },
    { id: 't-3', key: 'CORE-3', project: 'p', fields: { status: 'ready' } },
  ];
  const run = (id, task, state, createdAtMs) => ({ id, project: 'p', task, state, createdAtMs });
  const runs = [
    run('finished', 't-1', 'failed', 1),
    run('finished-by-key', 'CORE-1', 'failed', 2),
    run('tried-again', 't-2', 'failed', 3),
    run('working', 't-2', 'working', 4),
    run('still-failed', 't-3', 'failed', 5),
    run('unknown-task', 't-9', 'checks-failed', 6),
  ];
  const shown = runs.filter((r) => workState(r) === 'failed' && failedNow(runs, tasks)(r)).map((r) => r.id);
  assert.deepEqual(shown, ['still-failed', 'unknown-task']);
});

test('a key shared by two projects is told apart', () => {
  const tasks = [{ id: 't-1', key: 'A-1', project: 'p', fields: { status: 'landed' } }];
  const r = { project: 'q', task: 'A-1', state: 'failed', createdAtMs: 1 };
  assert.equal(failedNow([r], tasks)(r), true);
});
