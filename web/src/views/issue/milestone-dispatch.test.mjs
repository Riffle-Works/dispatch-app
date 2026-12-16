// node --test web/src/views/issue/milestone-dispatch.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { dispatchedReport, milestoneButton, queuedTasks, showsButton } from './milestone-dispatch.ts';

const kid = (id, over = {}) => ({ id, title: `Task ${id}`, status: 'todo', wave: 0, phase: 'waiting', run: null, done: false, queued: false, ...over });
const progress = (children, dispatch = null) => ({ milestone: 'm', branch: 'milestone/m', children, dispatch });

test('nothing read yet: no button', () => {
  assert.equal(showsButton(milestoneButton(null)), false);
  assert.equal(showsButton(milestoneButton(undefined)), false);
});

test('never dispatched, open tasks: Dispatch, no Stop, no line', () => {
  const b = milestoneButton(progress([kid('a'), kid('b', { wave: 1 })]));
  assert.equal(b.canDispatch, true);
  assert.equal(b.canStop, false);
  assert.equal(b.line, null);
  assert.equal(showsButton(b), true);
});

test('every task done: no button', () => {
  const b = milestoneButton(progress([kid('a', { done: true, phase: 'done' }), kid('b', { done: true, phase: 'done' })]));
  assert.equal(showsButton(b), false);
});

test('no tasks: no button', () => {
  assert.equal(showsButton(milestoneButton(progress([]))), false);
});

test('running: the wave counted from 1, running and queued counted, Stop offered', () => {
  const b = milestoneButton(
    progress(
      [
        kid('a', { done: true, phase: 'done' }),
        kid('b', { wave: 1, run: 'r1', phase: 'working' }),
        kid('c', { wave: 1, run: 'r2', phase: 'checking' }),
        kid('d', { wave: 2, queued: true }),
      ],
      { state: 'running', wave: 1, atMs: 1 }
    )
  );
  assert.equal(b.wave, 2);
  assert.equal(b.running, 2);
  assert.equal(b.queued, 1);
  assert.equal(b.line, 'Wave 2 · 2 running · 1 queued');
  assert.equal(b.canStop, true);
  // Every open task is running or queued: dispatching again would add nothing.
  assert.equal(b.canDispatch, false);
  assert.equal(showsButton(b), true);
});

test('a run that ended does not count as running, and its task can be dispatched again', () => {
  const b = milestoneButton(progress([kid('a', { run: 'r1', phase: 'failed' }), kid('b', { queued: true })], { state: 'running', wave: 0, atMs: 1 }));
  assert.equal(b.running, 0);
  assert.equal(b.canDispatch, true);
  assert.equal(b.line, 'Wave 1 · 0 running · 1 queued');
});

test('a task with no run reads phase `waiting`, which is not a live run', () => {
  assert.equal(milestoneButton(progress([kid('a', { phase: 'waiting', run: null })])).running, 0);
  assert.equal(milestoneButton(progress([kid('a', { phase: 'waiting', run: 'r1' })])).running, 1);
});

test('stopped or done dispatch: no line, no Stop', () => {
  for (const state of ['stopped', 'done']) {
    const b = milestoneButton(progress([kid('a')], { state, wave: null, atMs: 1 }));
    assert.equal(b.line, null);
    assert.equal(b.canStop, false);
    assert.equal(b.canDispatch, true);
  }
});

test('queuedTasks: queued and open only, across milestones', () => {
  const ids = queuedTasks([
    progress([kid('a', { queued: true }), kid('b', { queued: true, done: true }), kid('c')]),
    progress([kid('d', { queued: true })]),
  ]);
  assert.deepEqual([...ids].sort(), ['a', 'd']);
});

test('dispatchedReport: counts, and the refused ones by title', () => {
  const t = (id, reason) => ({ id, key: `K-${id}`, title: `Task ${id}`, wave: 0, reason });
  assert.deepEqual(dispatchedReport({ milestone: 'm', started: [t('a')], queued: [t('b'), t('c')], skipped: [], failed: [] }), {
    ok: true,
    title: '1 started · 2 queued',
  });
  const r = dispatchedReport({ milestone: 'm', started: [], queued: [], skipped: [], failed: [t('a', 'no agent')] });
  assert.equal(r.ok, false);
  assert.equal(r.title, '0 started · 0 queued · 1 failed');
  assert.equal(r.description, 'Task a: no agent');
});
