// node --test web/src/components/project-slots.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { slotsOf } from './project-slots.ts';

const p = (id, addedAtMs) => ({ id, addedAtMs });

test('eight projects have eight colours, the oldest first', () => {
  const eight = Array.from({ length: 8 }, (_, i) => p(`p-${i}`, 100 - i));
  const slots = slotsOf(eight, {});
  assert.equal(new Set(Object.values(slots)).size, 8);
  assert.equal(slots['p-7'], 1);
});

test('a project keeps its colour when others come and go', () => {
  const first = slotsOf([p('a', 1), p('b', 2), p('c', 3)], {});
  assert.deepEqual(first, { a: 1, b: 2, c: 3 });
  const next = slotsOf([p('c', 3), p('d', 0), p('a', 1)], first);
  assert.deepEqual(next, { a: 1, c: 3, d: 2 });
});

test('a ninth shares the first colour, and a bad save is given a new one', () => {
  const nine = slotsOf(Array.from({ length: 9 }, (_, i) => p(`p-${i}`, i)), {});
  assert.equal(nine['p-8'], 1);
  assert.deepEqual(slotsOf([p('a', 1), p('b', 2)], { a: 99, b: 'x' }), { a: 1, b: 2 });
});
