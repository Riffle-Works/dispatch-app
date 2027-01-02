// What an open title or description editor saves when the task changes under it.
// node --test web/src/views/issue/edit.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { begin, finish } from './edit.ts';

test('leaving an editor without typing saves nothing, whatever changed meanwhile', () => {
  const from = begin('old text', 3);
  assert.equal(finish(from, 'old text'), null);
  assert.equal(finish(begin('old text\n', 3), 'old text'), null, 'a trailing line break is not an edit');
});

test('an edit is saved against the revision it began from, not the newest', () => {
  assert.deepEqual(finish(begin('old text', 3), 'old text, mine'), { value: 'old text, mine', base: 3 });
});
