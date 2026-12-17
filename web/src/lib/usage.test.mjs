// node --test web/src/lib/usage.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clock, isOutOfUsage, outOfUsageWords, resetsWords } from './usage.ts';

// Local times, so the words hold in any zone.
const at = (day, h, m = 0) => new Date(2026, 11, day, h, m).getTime();
const now = at(16, 13); // Wed Dec 16, 1 PM

test('a time today reads as a clock', () => {
  assert.equal(clock(at(16, 16), now), '4 PM');
  assert.equal(clock(at(16, 21, 30), now), '9:30 PM');
  assert.equal(clock(at(16, 0, 5), now), '12:05 AM');
  assert.equal(clock(at(16, 12), now), '12 PM');
});

test('later days say which', () => {
  assert.equal(clock(at(17, 9), now), 'tomorrow 9 AM');
  assert.equal(clock(at(21, 9), now), 'Mon 9 AM');
  assert.equal(clock(at(28, 9), now), 'Dec 28 9 AM');
});

test('out of usage, with and without a reset time', () => {
  assert.equal(outOfUsageWords({ resetsAtMs: at(16, 16) }, now), 'Out of usage. Resets 4 PM.');
  assert.equal(outOfUsageWords({ resetsAtMs: null }, now), 'Out of usage.');
  assert.equal(outOfUsageWords(undefined, now), 'Out of usage.');
});

test('says the core tries again only while that is still ahead', () => {
  const l = { resetsAtMs: at(16, 16), retryAtMs: at(16, 16) };
  assert.equal(resetsWords(l, now), 'Resets 4 PM. Tries again then.');
  assert.equal(resetsWords({ resetsAtMs: at(16, 16), retryAtMs: null }, now), 'Resets 4 PM.');
  assert.equal(resetsWords(l, at(16, 17)), 'Reset 4 PM.');
});

test('only a failed run out of usage counts', () => {
  assert.equal(isOutOfUsage({ state: 'failed', failure: { kind: 'usage-limit' } }), true);
  assert.equal(isOutOfUsage({ state: 'failed', failure: { kind: 'agent' } }), false);
  assert.equal(isOutOfUsage({ state: 'failed', failure: null }), false);
  assert.equal(isOutOfUsage({ state: 'working', failure: { kind: 'usage-limit' } }), false);
});
