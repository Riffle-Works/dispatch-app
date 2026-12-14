// node --test web/src/views/issues/selection.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clickIntent, EMPTY, howMany, prune, selectRange, setMany, toggle, visibleOrder } from './selection.ts';

const ids = (s) => [...s.ids].sort();
const order = ['p/a', 'p/b', 'p/c', 'p/d', 'p/e'];

test('toggle adds, then removes, and moves the anchor', () => {
  const one = toggle(EMPTY, 'p/b');
  assert.deepEqual(ids(one), ['p/b']);
  assert.equal(one.anchor, 'p/b');
  const none = toggle(one, 'p/b');
  assert.deepEqual(ids(none), []);
  assert.equal(none.anchor, 'p/b');
});

test('toggle leaves the old selection alone', () => {
  const s = toggle(EMPTY, 'p/a');
  toggle(s, 'p/c');
  assert.deepEqual(ids(s), ['p/a']);
});

test('range from the anchor, downward and upward', () => {
  const s = toggle(EMPTY, 'p/b');
  assert.deepEqual(ids(selectRange(s, order, 'p/d')), ['p/b', 'p/c', 'p/d']);
  assert.deepEqual(ids(selectRange(s, order, 'p/a')), ['p/a', 'p/b']);
});

test('range keeps the anchor and what was already selected', () => {
  const s = toggle(toggle(EMPTY, 'p/e'), 'p/a');
  const r = selectRange(s, order, 'p/b');
  assert.deepEqual(ids(r), ['p/a', 'p/b', 'p/e']);
  assert.equal(r.anchor, 'p/a');
});

test('range with no anchor toggles the one row', () => {
  const r = selectRange(EMPTY, order, 'p/c');
  assert.deepEqual(ids(r), ['p/c']);
  assert.equal(r.anchor, 'p/c');
});

test('range from an anchor no longer shown toggles the one row', () => {
  const s = { ids: new Set(['p/z']), anchor: 'p/z' };
  assert.deepEqual(ids(selectRange(s, order, 'p/c')), ['p/c', 'p/z']);
});

test('prune drops rows that left, and an anchor that left', () => {
  const s = toggle(toggle(EMPTY, 'p/a'), 'p/b');
  const p = prune(s, new Set(['p/a']));
  assert.deepEqual(ids(p), ['p/a']);
  assert.equal(p.anchor, null);
});

test('prune keeps the same object when nothing left', () => {
  const s = toggle(EMPTY, 'p/a');
  assert.equal(prune(s, new Set(['p/a', 'p/b'])), s);
});

test('click intent', () => {
  const k = (o) => ({ metaKey: false, ctrlKey: false, shiftKey: false, ...o });
  assert.equal(clickIntent(k({})), 'open');
  assert.equal(clickIntent(k({ metaKey: true })), 'toggle');
  assert.equal(clickIntent(k({ ctrlKey: true })), 'toggle');
  assert.equal(clickIntent(k({ shiftKey: true })), 'range');
});

const row = (id) => ({ task: { project: 'p', id } });
const sec = (key, rows, subs = []) => ({ key, rows: rows.map(row), subs });

test('visible order: list, skipping folded groups and sub-groups', () => {
  const list = [sec('todo', ['a', 'b']), sec('done', ['c']), sec(null, ['d'])];
  assert.deepEqual(visibleOrder(list, new Set(), false), ['p/a', 'p/b', 'p/c', 'p/d']);
  assert.deepEqual(visibleOrder(list, new Set(['g:done', 'g:']), false), ['p/a', 'p/b']);
  const subbed = [sec('todo', [], [sec('ann', ['a']), sec('bo', ['b'])])];
  assert.deepEqual(visibleOrder(subbed, new Set(['g:todo/ann']), false), ['p/b']);
});

test('visible order: board, column by column, lane by lane, no-value lane last', () => {
  assert.deepEqual(visibleOrder([sec('todo', ['a']), sec('done', ['b'])], new Set(), true), ['p/a', 'p/b']);
  const cols = [sec('todo', [], [sec(null, ['n1']), sec('ann', ['a1'])]), sec('done', [], [sec('ann', ['a2'])])];
  assert.deepEqual(visibleOrder(cols, new Set(), true), ['p/a1', 'p/a2', 'p/n1']);
  assert.deepEqual(visibleOrder(cols, new Set(['lane:ann']), true), ['p/n1']);
});

test('a group checkbox selects every row in it, or clears them', () => {
  const some = setMany(EMPTY, ['a', 'b'], true);
  assert.deepEqual([...some.ids], ['a', 'b']);
  assert.equal(howMany(some, ['a', 'b']), 'all');
  assert.equal(howMany(some, ['a', 'c']), 'some');
  assert.equal(howMany(setMany(some, ['a', 'b'], false), ['a', 'b']), 'none');
});
