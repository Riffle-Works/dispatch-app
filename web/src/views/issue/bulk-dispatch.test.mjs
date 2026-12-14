// node --test web/src/views/issue/bulk-dispatch.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dispatchReport, planDispatch, taskName } from './bulk-dispatch.ts';

const task = (id, fields = {}, key) => ({ id, project: 'p', key, fields: { status: 'todo', title: `Task ${id}`, ...fields } });
const run = (task, state) => ({ id: `r-${task}`, project: 'p', task, state, updatedAtMs: 1 });
const names = (ts) => ts.map((t) => t.id);

test('plan: starts the open ones, skips running, done, canceled and containers', () => {
  const tasks = [
    task('a'),
    task('b'),
    task('c', { status: 'done' }),
    task('d', { status: 'canceled' }),
    task('e', { kind: 'milestone' }),
    task('f'),
  ];
  const plan = planDispatch([run('b', 'working'), run('f', 'failed')], tasks);
  assert.deepEqual(names(plan.start), ['a', 'f']);
  assert.deepEqual(names(plan.running), ['b']);
  assert.deepEqual(names(plan.skipped), ['c', 'd', 'e']);
});

test('plan: a done task with a live run counts as running', () => {
  const plan = planDispatch([run('a', 'checking')], [task('a', { status: 'done' })]);
  assert.deepEqual(names(plan.running), ['a']);
});

test('report: counts, joined', () => {
  const plan = { start: [task('a'), task('b'), task('c')], running: [task('d')], skipped: [] };
  assert.deepEqual(dispatchReport(plan, []), { title: '3 dispatched · 1 already running', ok: true });
});

test('report: failures named by title', () => {
  const a = task('a', { title: 'Fix login' });
  const b = task('b', { title: '' }, 'APP-7');
  const plan = { start: [a, b, task('c')], running: [], skipped: [task('d', { status: 'done' })] };
  assert.deepEqual(dispatchReport(plan, [a, b]), {
    title: '1 dispatched · 2 failed · 1 skipped',
    description: 'Failed: Fix login, APP-7',
    ok: false,
  });
});

test('report: nothing to do', () => {
  assert.equal(dispatchReport({ start: [], running: [], skipped: [] }, []).title, 'Nothing to dispatch');
});

test('task name never falls back to the id', () => {
  assert.equal(taskName(task('t-123', { title: '  ' })), 'Untitled');
  assert.equal(taskName(task('t-123', { title: ' Ship it ' })), 'Ship it');
});
