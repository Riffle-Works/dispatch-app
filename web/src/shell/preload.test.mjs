// node --test web/src/shell/preload.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { preloadIdle } from './preload.ts';

test('loads go a batch at a time, each batch in its own idle moment', async () => {
  const idles = [];
  const started = [];
  const loads = [1, 2, 3, 4, 5].map((n) => () => {
    started.push(n);
    return n === 2 ? Promise.reject(new Error('no chunk')) : Promise.resolve();
  });
  preloadIdle(loads, 2, (f) => idles.push(f));
  assert.deepEqual(started, []);
  for (const want of [[1, 2], [1, 2, 3, 4], [1, 2, 3, 4, 5]]) {
    idles.shift()();
    assert.deepEqual(started, want);
    await new Promise((r) => setTimeout(r, 0));
  }
  idles.shift()();
  assert.equal(idles.length, 0);
});
