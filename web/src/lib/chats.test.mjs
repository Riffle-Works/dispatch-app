// node --test web/src/lib/chats.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { groupChats, pickedOf, placeOf, toggle, toggleGroup } from './chats.ts';

const projects = [
  { id: 'p1', name: 'Shop', path: '/w/shop' },
  { id: 'p2', name: 'Shop API', path: '/w/shop/api/' },
];
const chat = (id, folder, updatedAtMs, more = {}) => ({ id, title: id, folder, updatedAtMs, ...more });

test('a session belongs to the deepest project its folder is in', () => {
  assert.deepEqual(placeOf('/w/shop/web', projects), { key: 'p1', name: 'Shop' });
  assert.deepEqual(placeOf('/w/shop/api', projects), { key: 'p2', name: 'Shop API' });
  assert.deepEqual(placeOf('/w/shop/.claude/worktrees/x', projects), { key: 'p1', name: 'Shop' });
});

test('one outside every project goes by its folder, and a worktree by its repository', () => {
  assert.deepEqual(placeOf('/w/shop-two', projects), { key: '/w/shop-two', name: 'shop-two' });
  assert.deepEqual(placeOf('/w/notes/.claude/worktrees/x', projects), { key: '/w/notes', name: 'notes' });
  assert.equal(placeOf(null, projects).name, 'No folder');
});

test('groups and what is in them are latest first', () => {
  const groups = groupChats([chat('a', '/w/notes', 1), chat('b', '/w/shop', 2), chat('c', '/w/notes', 3)], projects);
  assert.deepEqual(
    groups.map((g) => [g.name, g.chats.map((c) => c.id)]),
    [
      ['notes', ['c', 'a']],
      ['Shop', ['b']],
    ]
  );
});

test('a group is picked and let go whole, without the ones already here', () => {
  const chats = [chat('a', '/w', 1), chat('b', '/w', 1), chat('c', '/w', 1, { imported: true })];
  assert.equal(pickedOf(chats, new Set()), 'none');
  const one = toggle('a', new Set(['z']));
  assert.equal(pickedOf(chats, one), 'some');
  const all = toggleGroup(chats, one);
  assert.deepEqual([...all].sort(), ['a', 'b', 'z']);
  assert.equal(pickedOf(chats, all), 'all');
  assert.deepEqual([...toggleGroup(chats, all)], ['z']);
  assert.equal(pickedOf([chats[2]], new Set()), 'none', 'nothing left to pick is not picked');
  assert.deepEqual([...toggle('a', one)], ['z']);
});
