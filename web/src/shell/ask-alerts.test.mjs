// node --test web/src/shell/ask-alerts.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { askToOpen, newAsks, NOTHING_SEEN, OPEN_WITHIN_MS } from './ask-alerts.ts';

const a = (item) => ({ item });

test('asks waiting at start are not notified; each later one is, once', () => {
  let r = newAsks(NOTHING_SEEN, [a('m-1')]);
  assert.deepEqual(r.notify, []);
  r = newAsks(r.seen, [a('m-1'), a('m-2')]);
  assert.deepEqual(r.notify, [a('m-2')]);
  r = newAsks(r.seen, [a('m-2')]);
  assert.deepEqual(r.notify, []);
  // One that went and came back is news again.
  r = newAsks(r.seen, [a('m-1'), a('m-2')]);
  assert.deepEqual(r.notify, [a('m-1')]);
});

test('coming forward opens the last notified ask while it is recent and still waits', () => {
  const last = { item: 'm-2', atMs: 1000 };
  assert.equal(askToOpen(last, 2000, new Set(['m-2'])), 'm-2');
  assert.equal(askToOpen(last, 2000, new Set()), null);
  assert.equal(askToOpen(last, 1000 + OPEN_WITHIN_MS + 1, new Set(['m-2'])), null);
  assert.equal(askToOpen(null, 2000, new Set(['m-2'])), null);
});
