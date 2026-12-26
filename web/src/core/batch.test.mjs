// node --test web/src/core/batch.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBatch } from './batch.ts';

const whole = (epoch, seq, lists) => ({ epoch, seq, lists, whole: true });
const put = (list, at, item) => ({ list, at, item });
const gone = (list, ...at) => ({ list, gone: at });
const edits = (epoch, from, seq, ...e) => ({ epoch, from, seq, edits: e });

/** A batch whose "next frame" is a call the test makes. */
function setup() {
  const applied = [];
  let pending = [];
  let rereads = 0;
  const b = createBatch(
    (lists, events) => applied.push({ lists, events }),
    (run) => pending.push(run),
    () => rereads++
  );
  const frame = () => {
    const p = pending;
    pending = [];
    p.forEach((f) => f());
  };
  const shown = () => applied.findLast((a) => a.lists)?.lists;
  return { b, applied, frame, shown, asked: () => pending.length, rereads: () => rereads };
}

test('a burst of edits and events is one apply on the next frame', () => {
  const { b, applied, frame, asked } = setup();
  b.snapshot(whole(1, 0, { tasks: [] }));
  applied.length = 0;
  for (let i = 1; i <= 500; i++) {
    b.lists(edits(1, i - 1, i, put('tasks', i - 1, i)));
    b.event({ seq: i, kind: 'task.created' });
  }
  assert.equal(asked(), 1, 'one frame asked for, however many messages');
  assert.equal(applied.length, 0, 'nothing applied before the frame');
  frame();
  assert.equal(applied.length, 1);
  assert.deepEqual(applied[0].lists, { seq: 500, lists: { tasks: Array.from({ length: 500 }, (_, i) => i + 1) } });
  assert.equal(applied[0].events.length, 500);
  assert.equal(applied[0].events[0].seq, 1, 'events stay in order');
});

test('an edit replaces, appends or removes in place; the rest keeps its identity', () => {
  const { b, frame, shown } = setup();
  const [t0, t1, t2, r] = [{ id: 0 }, { id: 1 }, { id: 2 }, { id: 'r' }];
  b.snapshot(whole(1, 5, { tasks: [t0, t1, t2], runs: [r] }));
  const before = shown().lists;
  b.lists(edits(1, 3, 6, put('tasks', 1, { id: 1, x: 1 })));
  b.lists(edits(1, 6, 9, put('tasks', 3, { id: 3 })));
  frame();
  const now = shown().lists;
  assert.deepEqual(now.tasks, [{ id: 0 }, { id: 1, x: 1 }, { id: 2 }, { id: 3 }]);
  assert.notEqual(now.tasks, before.tasks, 'a changed list is a new array');
  assert.deepEqual(before.tasks, [t0, t1, t2], 'and the one React holds is as it was');
  assert.equal(now.tasks[0], t0);
  assert.equal(now.tasks[2], t2);
  assert.equal(now.runs, before.runs, 'an untouched list is the same array');
  b.lists(edits(1, 9, 10, gone('tasks', 0, 2), gone('runs', 0)));
  frame();
  assert.deepEqual(shown().lists, { tasks: [{ id: 1, x: 1 }, { id: 3 }], runs: [] });
});

test('a repeated edit changes nothing', () => {
  const { b, applied, frame, shown, rereads } = setup();
  b.snapshot(whole(1, 1, { tasks: ['a', 'b'] }));
  b.lists(edits(1, 1, 2, gone('tasks', 0)));
  b.lists(edits(1, 1, 2, gone('tasks', 0)));
  frame();
  assert.deepEqual(shown().lists.tasks, ['b']);
  applied.length = 0;
  b.lists(edits(1, 1, 2, gone('tasks', 0)));
  frame();
  assert.equal(applied.length, 0);
  assert.equal(rereads(), 0);
});

test('after a missed edit nothing more is applied until the lists are read again, once', () => {
  const { b, frame, shown, rereads } = setup();
  b.snapshot(whole(1, 1, { tasks: ['a'] }));
  // 2 is lost.
  b.lists(edits(1, 2, 3, put('tasks', 2, 'c')));
  b.event({ kind: 'x' });
  frame();
  b.lists(edits(1, 3, 4, put('tasks', 3, 'd')));
  frame();
  assert.deepEqual(shown().lists.tasks, ['a']);
  assert.equal(rereads(), 1);
  // The answer was taken at 3: only what came after it is still to apply.
  b.snapshot(whole(1, 3, { tasks: ['a', 'b', 'c'] }));
  assert.deepEqual(shown(), { seq: 4, lists: { tasks: ['a', 'b', 'c', 'd'] } });
  b.lists(edits(1, 4, 5, gone('tasks', 0)));
  frame();
  assert.deepEqual(shown().lists.tasks, ['b', 'c', 'd']);
  assert.equal(rereads(), 1);
});

test('a read that failed is tried again with the next message', () => {
  const { b, frame, rereads } = setup();
  b.snapshot(whole(1, 1, { tasks: [] }));
  b.lists(edits(1, 2, 3, put('tasks', 0, 'c')));
  frame();
  b.unread();
  b.lists(edits(1, 3, 4, put('tasks', 0, 'd')));
  frame();
  assert.equal(rereads(), 2);
});

test('an answer that does not help is not asked for again until the host speaks', () => {
  const { b, frame, asked, rereads } = setup();
  b.snapshot(whole(1, 1, { tasks: [] }));
  b.lists(edits(1, 2, 3, put('tasks', 0, 'c')));
  frame();
  b.snapshot(whole(1, 1, { tasks: [] }));
  assert.equal(asked(), 0);
  assert.equal(rereads(), 1);
  b.lists(edits(1, 3, 4, put('tasks', 0, 'd')));
  frame();
  assert.equal(rereads(), 2);
});

test('edits that arrive before the first read wait for it', () => {
  const { b, applied, frame, shown, rereads } = setup();
  b.lists(edits(1, 3, 4, put('tasks', 0, 'old')));
  b.lists(edits(1, 4, 6, put('tasks', 1, 'b')));
  frame();
  assert.equal(applied.length, 0);
  assert.equal(rereads(), 0, 'the first read is already on its way');
  b.snapshot(whole(1, 5, { tasks: ['a'] }));
  assert.deepEqual(shown(), { seq: 6, lists: { tasks: ['a', 'b'] } });
});

test('a fresh subscription replaces everything, and its numbers may start again', () => {
  const { b, frame, shown, rereads } = setup();
  b.snapshot(whole(1, 90, { tasks: ['a'], runs: ['r'] }));
  b.lists(edits(1, 90, 91, put('tasks', 0, 'x')));
  b.lists(whole(2, 4, { tasks: ['new'] }));
  b.lists(edits(2, 4, 5, put('tasks', 1, 'newer')));
  frame();
  assert.deepEqual(shown(), { seq: 5, lists: { tasks: ['new', 'newer'] } });
  // Late words of the old subscription, and an answer older than what is shown.
  b.lists(edits(1, 91, 92, gone('tasks', 0)));
  b.snapshot(whole(2, 4, { tasks: ['new'] }));
  frame();
  assert.deepEqual(shown().lists.tasks, ['new', 'newer']);
  assert.equal(rereads(), 0);
});

test('an edit of a subscription whose lists never came asks for them', () => {
  const { b, frame, shown, rereads } = setup();
  b.snapshot(whole(1, 9, { tasks: ['a'] }));
  b.lists(edits(2, 3, 4, gone('tasks', 0)));
  frame();
  assert.equal(rereads(), 1);
  assert.deepEqual(shown().lists.tasks, ['a']);
});

test('a panel that sorts the list it was given does not move later edits', () => {
  const { b, frame, shown } = setup();
  b.snapshot(whole(1, 1, { tasks: ['c', 'b', 'a'] }));
  shown().lists.tasks.sort();
  b.lists(edits(1, 1, 2, put('tasks', 0, 'C')));
  frame();
  assert.deepEqual(shown().lists.tasks, ['C', 'b', 'a']);
});

test('a frame with nothing waiting applies nothing', () => {
  const { b, applied, frame } = setup();
  b.snapshot(whole(1, 1, {}));
  applied.length = 0;
  b.flush();
  frame();
  assert.equal(applied.length, 0);
});
