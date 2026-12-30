// node --test web/src/lib/window.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { withTabStops } from './window.ts';

test('the ends, and the focused row with its neighbours, join the rows on screen in order', () => {
  assert.deepEqual(withTabStops([40, 41, 42], -1, 200), [0, 40, 41, 42, 199]);
  assert.deepEqual(withTabStops([40, 41, 42], 7, 200), [0, 6, 7, 8, 40, 41, 42, 199]);
  assert.deepEqual(withTabStops([40, 41, 42], 150, 200), [0, 40, 41, 42, 149, 150, 151, 199]);
});

test('never a row outside the list, nor one twice', () => {
  assert.deepEqual(withTabStops([5], 0, 10), [0, 1, 5, 9]);
  assert.deepEqual(withTabStops([5], 9, 10), [0, 5, 8, 9]);
  const all = [0, 1, 2];
  assert.equal(withTabStops(all, 1, 3), all);
  assert.deepEqual(withTabStops([], -1, 0), []);
});
