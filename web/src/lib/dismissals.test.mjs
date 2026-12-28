import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dismissals, HOLD_MS, keyOf } from './dismissals.ts';

/** A clock the test moves by hand. */
function setup(send = async () => {}) {
  const timers = new Set();
  const sent = [];
  const d = dismissals(
    (item) => (sent.push(item), send(item)),
    (f, ms) => {
      const t = { f, ms };
      timers.add(t);
      return () => timers.delete(t);
    }
  );
  const pass = async () => {
    for (const t of [...timers]) {
      timers.delete(t);
      t.f();
    }
    await new Promise((r) => setImmediate(r));
  };
  return { d, sent, timers, pass };
}
const run = { item: 'r-1', atMs: 5 };

test('a dismissal waits, then is sent once', async () => {
  const { d, sent, timers, pass } = setup();
  d.hold(run);
  d.hold(run);
  assert.equal(timers.size, 1);
  assert.equal([...timers][0].ms, HOLD_MS);
  assert.deepEqual([d.get(keyOf(run)).state, sent], ['held', []]);
  await pass();
  assert.deepEqual([d.get(keyOf(run)).state, sent], ['sent', ['r-1']]);
});

test('undone in time, the core never hears of it', async () => {
  const { d, sent, pass } = setup();
  d.hold(run);
  d.undo(run);
  await pass();
  assert.deepEqual([d.get(keyOf(run)), sent], [undefined, []]);
});

test('once sent there is nothing to undo', async () => {
  const { d, pass } = setup();
  d.hold(run);
  await pass();
  d.undo(run);
  assert.equal(d.get(keyOf(run)).state, 'sent');
});

test('refused, it says why and can be tried again', async () => {
  const { d, sent, pass } = setup(async () => {
    throw 'gone';
  });
  d.hold(run);
  await pass();
  assert.deepEqual(d.get(keyOf(run)), { state: 'refused', why: 'gone' });
  d.hold(run);
  await pass();
  assert.equal(sent.length, 2);
});

test('the same run waiting again later is not already dismissed', async () => {
  const { d, pass } = setup();
  d.hold(run);
  await pass();
  assert.equal(d.get(keyOf({ ...run, atMs: 9 })), undefined);
});
