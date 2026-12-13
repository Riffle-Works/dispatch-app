// node --test web/src/lib/debounce.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { debounce } from './debounce.ts';

test('a burst runs once, after the last ask', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let runs = 0;
  const d = debounce(() => runs++, 150);
  d.schedule();
  t.mock.timers.tick(100);
  d.schedule();
  t.mock.timers.tick(100);
  assert.equal(runs, 0);
  t.mock.timers.tick(50);
  assert.equal(runs, 1);
  t.mock.timers.tick(1000);
  assert.equal(runs, 1);
});

test('a steady stream still runs every maxWait', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let runs = 0;
  const d = debounce(() => runs++, 150, 500);
  for (let i = 0; i < 10; i++) {
    d.schedule();
    t.mock.timers.tick(100);
  }
  assert.equal(runs, 2);
});

test('cancel drops the pending run', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let runs = 0;
  const d = debounce(() => runs++, 150);
  d.schedule();
  d.cancel();
  t.mock.timers.tick(1000);
  assert.equal(runs, 0);
});
