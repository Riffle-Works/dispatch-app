// node --test web/src/core/batch.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBatch } from './batch.ts';

/** A batch whose "next frame" is a call the test makes. */
function setup() {
  const applied = [];
  let pending = [];
  const b = createBatch(
    (lists, events) => applied.push({ lists, events }),
    (run) => pending.push(run)
  );
  const frame = () => {
    const p = pending;
    pending = [];
    p.forEach((f) => f());
  };
  return { b, applied, frame, asked: () => pending.length };
}

test('a burst of lists and events is one apply on the next frame', () => {
  const { b, applied, frame, asked } = setup();
  for (let i = 1; i <= 500; i++) {
    b.lists({ seq: i, lists: { tasks: [i] } });
    b.event({ seq: i, kind: 'task.created' });
  }
  assert.equal(asked(), 1, 'one frame asked for, however many messages');
  assert.equal(applied.length, 0, 'nothing applied before the frame');
  frame();
  assert.equal(applied.length, 1);
  assert.deepEqual(applied[0].lists, { seq: 500, lists: { tasks: [500] }, whole: false });
  assert.equal(applied[0].events.length, 500);
  assert.equal(applied[0].events[0].seq, 1, 'events stay in order');
});

test('lists from different messages merge, the later winning', () => {
  const { b, applied, frame } = setup();
  b.lists({ seq: 1, lists: { tasks: ['a'], runs: ['r'] } });
  b.lists({ seq: 2, lists: { tasks: ['b'] } });
  frame();
  assert.deepEqual(applied[0].lists.lists, { tasks: ['b'], runs: ['r'] });
});

test('a whole snapshot replaces partial lists that waited, and later partials merge into it', () => {
  const { b, applied, frame } = setup();
  b.lists({ seq: 1, lists: { runs: ['old'] } });
  b.lists({ seq: 2, lists: { tasks: ['t'] }, whole: true });
  b.lists({ seq: 3, lists: { docs: ['d'] } });
  frame();
  assert.deepEqual(applied[0].lists, { seq: 3, lists: { tasks: ['t'], docs: ['d'] }, whole: true });
});

test('lists a snapshot already has are dropped; newer ones stay', () => {
  const { b, applied, frame } = setup();
  b.lists({ seq: 4, lists: { tasks: ['stale'] } });
  b.drop(4);
  b.event({ kind: 'x' });
  frame();
  assert.equal(applied[0].lists, null);
  b.lists({ seq: 9, lists: { tasks: ['new'] } });
  b.drop(4);
  frame();
  assert.deepEqual(applied[1].lists.lists, { tasks: ['new'] });
});

test('a frame with nothing waiting applies nothing', () => {
  const { b, applied, frame } = setup();
  b.lists({ seq: 1, lists: {} });
  b.drop(1);
  frame();
  assert.equal(applied.length, 0);
});
