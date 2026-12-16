// node --test web/src/shell/history.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LIMIT, back, canBack, canForward, closeTask, forward, go, here, start } from './history.ts';

const at = (view, args, task = null) => ({ view, args, task });
const issues = at('issues', undefined);
const board = at('board', { project: 'p' });
const run = at('run', { run: 'r-1' });
const taskA = { project: 'p', id: 'a' };

test('a fresh window has nowhere to go', () => {
  const h = start(issues);
  assert.equal(canBack(h), false);
  assert.equal(canForward(h), false);
  assert.equal(back(h), h);
  assert.equal(forward(h), h);
});

test('back and forward walk the places opened', () => {
  let h = go(go(start(issues), board), run);
  h = back(h);
  assert.deepEqual(here(h), board);
  assert.equal(canForward(h), true);
  h = back(h);
  assert.deepEqual(here(h), issues);
  assert.equal(canBack(h), false);
  h = forward(forward(h));
  assert.deepEqual(here(h), run);
  assert.equal(canForward(h), false);
});

test('going somewhere new after back drops what was forward', () => {
  let h = back(go(go(start(issues), board), run));
  h = go(h, at('settings', undefined));
  assert.equal(canForward(h), false);
  assert.deepEqual(h.places.map((p) => p.view), ['issues', 'board', 'settings']);
});

test('opening the same place again adds nothing, by contents', () => {
  const h = go(start(board), at('board', { project: 'p' }));
  assert.equal(h.places.length, 1);
  assert.equal(go(start(issues), at('issues', {})).places.length, 1);
  assert.equal(go(start(board), at('board', { project: 'q' })).places.length, 2);
});

test('a task opened over a page is a place of its own', () => {
  let h = go(start(board), { ...board, task: taskA });
  assert.equal(h.places.length, 2);
  h = back(h);
  assert.equal(here(h).task, null);
  assert.deepEqual(here(forward(h)).task, taskA);
});

test('closing a task steps back, and forward opens it again', () => {
  let h = closeTask(go(start(board), { ...board, task: taskA }));
  assert.deepEqual(here(h), board);
  assert.equal(canBack(h), false);
  assert.deepEqual(here(forward(h)).task, taskA);
});

test('closing a task opened where nothing led to the page replaces it', () => {
  // The task opened from a ⌘K jump that changed page in the same step.
  let h = go(start(issues), { ...board, task: taskA });
  h = closeTask(h);
  assert.deepEqual(here(h), board);
  assert.equal(h.places.length, 2);
  assert.equal(canForward(h), false);
});

test('closing with no task open changes nothing', () => {
  const h = go(start(issues), board);
  assert.equal(closeTask(h), h);
});

test('keeps the last LIMIT places', () => {
  let h = start(at('v', { n: 0 }));
  for (let n = 1; n <= LIMIT + 10; n++) h = go(h, at('v', { n }));
  assert.equal(h.places.length, LIMIT);
  assert.deepEqual(here(h).args, { n: LIMIT + 10 });
  assert.deepEqual(h.places[0].args, { n: 11 });
});
