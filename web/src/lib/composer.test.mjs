// node --test web/src/lib/composer.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { boxOf, delivered, left, refused, started, typed } from './composer.ts';

test('words typed for one run stay out of another’s box, and wait for you there', () => {
  let b = typed({}, 'r-1', 'delete the old table');
  assert.equal(boxOf(b, 'r-2').draft, '');
  b = typed(b, 'r-2', 'looks good');
  assert.equal(boxOf(b, 'r-1').draft, 'delete the old table');
  assert.equal(boxOf(b, 'r-2').draft, 'looks good');
});

test('a send that fails after you moved on goes back to its own box', () => {
  let b = started(typed({}, 'r-1', 'stop'), 'r-1');
  assert.deepEqual(boxOf(b, 'r-1'), { draft: '', sending: true, said: null });
  assert.equal(boxOf(b, 'r-2').sending, false);
  b = refused(typed(b, 'r-2', 'go on'), 'r-1', 'stop', 'Not sent: gone');
  assert.deepEqual(boxOf(b, 'r-1'), { draft: 'stop', sending: false, said: { ok: false, text: 'Not sent: gone' } });
  assert.deepEqual(boxOf(b, 'r-2'), { draft: 'go on', sending: false, said: null });
});

test('leaving clears a Sent, and keeps a failure', () => {
  const sent = delivered(started(typed({}, 'r-1', 'hi'), 'r-1'), 'r-1', { ok: true, text: 'Sent.' });
  assert.equal(boxOf(left(sent, 'r-1'), 'r-1').said, null);
  const failed = refused({}, 'r-1', 'hi', 'no');
  assert.equal(left(failed, 'r-1'), failed);
});

test('a run named like an object’s own method has an empty box', () => {
  assert.equal(boxOf({}, 'constructor').draft, '');
});
