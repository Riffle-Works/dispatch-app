// node --test web/src/views/issue/run-action.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { failureText, liveRun, runAction, runActionLabel, startParams } from './run-action.ts';

const task = (fields = {}) => ({ id: 't1', project: 'p', fields: { status: 'todo', ...fields } });
const run = (id, state, updatedAtMs = 1, over = {}) => ({ id, project: 'p', task: 't1', state, updatedAtMs, ...over });

test('no runs: dispatch', () => {
  assert.deepEqual(runAction([], task()), { kind: 'dispatch' });
});

test('a live run: open it', () => {
  assert.deepEqual(runAction([run('r1', 'working')], task()), { kind: 'open', run: 'r1' });
});

test('waiting counts as live', () => {
  assert.deepEqual(runAction([run('r1', 'waiting')], task()), { kind: 'open', run: 'r1' });
});

test('only ended runs: dispatch again', () => {
  for (const s of ['failed', 'stopped', 'closed', 'ready', 'pr-open', 'checks-failed', 'landed'])
    assert.deepEqual(runAction([run('r1', s)], task()), { kind: 'dispatch' }, s);
});

test('the newest live run wins', () => {
  const runs = [run('old', 'working', 1), run('new', 'checking', 5), run('dead', 'failed', 9)];
  assert.equal(liveRun(runs, 'p', 't1')?.id, 'new');
});

test("another task's or project's run does not count", () => {
  const runs = [run('a', 'working', 1, { task: 't2' }), run('b', 'working', 1, { project: 'q' })];
  assert.deepEqual(runAction(runs, task()), { kind: 'dispatch' });
});

test('done and canceled tasks: nothing', () => {
  for (const status of ['done', 'canceled', 'landed', 'dropped'])
    assert.deepEqual(runAction([], task({ status })), { kind: 'none' }, status);
});

test('a done task with a live run still opens it', () => {
  assert.deepEqual(runAction([run('r1', 'working')], task({ status: 'done' })), { kind: 'open', run: 'r1' });
});

test('containers: nothing', () => {
  for (const kind of ['project', 'milestone', 'initiative'])
    assert.deepEqual(runAction([], task({ kind })), { kind: 'none' }, kind);
  assert.deepEqual(runAction([], task({ kind: 'task' })), { kind: 'dispatch' });
});

test('labels', () => {
  assert.equal(runActionLabel({ kind: 'dispatch' }), 'Dispatch');
  assert.equal(runActionLabel({ kind: 'open', run: 'r' }), 'Open run');
});

test('failure text', () => {
  assert.equal(failureText(new Error('already holds task')), 'already holds task');
  assert.equal(failureText('already holds task'), 'already holds task');
});

test('start params: context only when it has text', () => {
  const t = { project: 'p', id: 't1' };
  assert.deepEqual(startParams(t), { project: 'p', task: 't1' });
  assert.deepEqual(startParams(t, '  \n '), { project: 'p', task: 't1' });
  assert.deepEqual(startParams(t, ' use the v2 API \n'), { project: 'p', task: 't1', context: 'use the v2 API' });
});

test('a run named by the task key, or waiting on someone, is live', () => {
  const keyed = { ...task(), key: 'APP-1' };
  assert.deepEqual(runAction([run('r1', 'working', 1, { task: 'APP-1' })], keyed), { kind: 'open', run: 'r1' });
  assert.deepEqual(runAction([run('r1', 'working', 1, { task: 'APP-1' })], task()), { kind: 'dispatch' }, 'no key, no match');
  assert.deepEqual(runAction([run('r1', 'checks-failed', 1, { waitingOn: ['human:w'] })], task()), { kind: 'open', run: 'r1' });
  assert.deepEqual(runAction([run('r1', 'checks-failed', 1, { waitingOn: [] })], task()), { kind: 'dispatch' });
});
