// node --test web/src/core/runlog.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { applyRunLog, mergeLog } from './runlog.ts';

const e = (n) => ({ n, kind: 'assistant', text: `entry ${n}` });
const ns = (log) => log.map((x) => x.n);

test('new entries append once, in order', () => {
  let log = applyRunLog(null, { run: 'r-1', entries: [e(1), e(2)] });
  log = applyRunLog(log, { run: 'r-1', entry: e(3) });
  log = applyRunLog(log, { run: 'r-1', entry: e(3) });
  log = applyRunLog(log, { run: 'r-1', entry: e(2) });
  assert.deepEqual(ns(log), [1, 2, 3]);
});

test('an entry that beats the first read is kept when the read lands', () => {
  const early = applyRunLog(null, { run: 'r-1', entry: e(3) });
  assert.deepEqual(ns(mergeLog([e(1), e(2)], early)), [1, 2, 3]);
  assert.deepEqual(ns(mergeLog([e(1), e(2), e(3)], early)), [1, 2, 3]);
});

test('a fresh read replaces the log and keeps what came after it', () => {
  const log = [e(1), e(2), e(3)];
  assert.deepEqual(ns(applyRunLog(log, { run: 'r-1', entries: [e(1), e(2)] })), [1, 2, 3]);
  assert.deepEqual(ns(applyRunLog(log, { run: 'r-1', entries: [] })), [1, 2, 3]);
});

test('nothing new keeps the same array', () => {
  const log = [e(1)];
  assert.equal(mergeLog(log, [e(1)]), log);
  assert.equal(applyRunLog(log, { run: 'r-1' }), log);
});
