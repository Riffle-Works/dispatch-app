// node --test web/src/lib/same.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { keepSame, sameJson } from './same.ts';

test('sameJson compares by contents', () => {
  assert.ok(sameJson({ a: [1, { b: null }] }, { a: [1, { b: null }] }));
  assert.ok(!sameJson({ a: [1] }, { a: { 0: 1 } }));
  assert.ok(!sameJson({ a: 1 }, { b: 1 }));
  assert.ok(!sameJson(null, {}));
});

test('keepSame keeps the old object for an equal value and takes a changed one', () => {
  const old = { item: 'g-1', todo: 'approve' };
  const prev = new Map([
    ['a', old],
    ['b', { item: 'r-1', todo: 'merge' }],
  ]);
  const next = keepSame(
    prev,
    new Map([
      ['a', { item: 'g-1', todo: 'approve' }],
      ['b', { item: 'r-1', todo: 'merged' }],
      ['c', null],
    ])
  );
  assert.equal(next.get('a'), old);
  assert.equal(next.get('b').todo, 'merged');
  assert.equal(next.get('c'), null);
});
