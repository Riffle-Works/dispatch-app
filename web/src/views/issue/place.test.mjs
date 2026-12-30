// node --test web/src/views/issue/place.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  byOrder,
  issueParent,
  leaveInitiative,
  members,
  milestoneOf,
  moveToMilestone,
  moveToProject,
  openCounts,
  projectOf,
  reorder,
} from './place.ts';

const t = (id, fields = {}) => ({ id, fields });
const board = [
  t('i', { kind: 'initiative' }),
  t('p', { kind: 'project', initiatives: ['i'] }),
  t('q', { kind: 'project', parent: 'i' }),
  t('m', { kind: 'milestone', parent: 'p' }),
  t('n', { kind: 'milestone', parent: 'q' }),
  t('a', { parent: 'p' }),
  t('b', { parent: 'm', milestone: 'm' }),
  t('c', { parent: 'b' }),
  t('d', { milestone: 'm' }),
  t('e', {}),
];
const get = (id) => board.find((x) => x.id === id);

test('place: project and milestone up the parent chain and the milestone field', () => {
  assert.equal(projectOf(board, get('a'))?.id, 'p');
  assert.equal(projectOf(board, get('b'))?.id, 'p');
  assert.equal(projectOf(board, get('c'))?.id, 'p');
  assert.equal(projectOf(board, get('d'))?.id, 'p');
  assert.equal(projectOf(board, get('e')), undefined);
  assert.equal(milestoneOf(board, get('c'))?.id, 'm');
  assert.equal(issueParent(board, get('c'))?.id, 'b');
  assert.equal(issueParent(board, get('b')), undefined);
});

test('moveToProject: rewrites a place-only parent, clears a milestone outside it, refuses a sub-issue', () => {
  assert.deepEqual(moveToProject(board, get('e'), 'q'), { parent: 'q' });
  assert.deepEqual(moveToProject(board, get('b'), 'q'), { parent: 'q', milestone: null });
  assert.deepEqual(moveToProject(board, get('a'), null), { parent: null });
  assert.equal(moveToProject(board, get('c'), 'q'), null);
});

test('moveToMilestone: the parent follows when it only holds a place', () => {
  assert.deepEqual(moveToMilestone(board, get('a'), 'm'), { milestone: 'm', parent: 'm' });
  assert.deepEqual(moveToMilestone(board, get('b'), null), { milestone: null, parent: 'p' });
  assert.deepEqual(moveToMilestone(board, get('c'), 'n'), { milestone: 'n' });
});

test('members: a project, a milestone, an initiative', () => {
  const p = members(board, get('p'));
  assert.deepEqual(p.milestones.map((x) => x.id), ['m']);
  assert.deepEqual(p.issues.map((x) => x.id).sort(), ['a', 'b', 'd']);
  assert.deepEqual(members(board, get('m')).issues.map((x) => x.id).sort(), ['b', 'd']);
  assert.deepEqual(members(board, get('i')).projects.map((x) => x.id).sort(), ['p', 'q']);
});

test('leaveInitiative drops the entry and a parent link', () => {
  assert.deepEqual(leaveInitiative(get('p'), 'i'), { initiatives: [] });
  assert.deepEqual(leaveInitiative(get('q'), 'i'), { parent: null });
});

test('byOrder: sortOrder first, unordered last, then created', () => {
  const list = [t('x', { created: '2' }), t('y', { sortOrder: 2 }), t('z', { sortOrder: 1 }), t('w', { created: '1' })];
  assert.deepEqual(byOrder(list).map((x) => x.id), ['z', 'y', 'w', 'x']);
});

test('reorder: midpoint between ordered neighbours', () => {
  const list = [t('a', { sortOrder: 1 }), t('b', { sortOrder: 2 }), t('c', { sortOrder: 3 })];
  assert.deepEqual(reorder(list, 'c', 0), [{ id: 'c', sortOrder: 0 }]);
  assert.deepEqual(reorder(list, 'c', 1), [{ id: 'c', sortOrder: 1.5 }]);
  assert.deepEqual(reorder(list, 'a', 2), [{ id: 'a', sortOrder: 4 }]);
  assert.deepEqual(reorder(list, 'b', 1), []);
});

test('reorder: numbers the whole list when a neighbour has no order', () => {
  const list = [t('a'), t('b'), t('c', { sortOrder: 3 })];
  assert.deepEqual(reorder(list, 'c', 0), [
    { id: 'c', sortOrder: 1 },
    { id: 'a', sortOrder: 2 },
    { id: 'b', sortOrder: 3 },
  ]);
});

test('place: a project counts the open tasks Tasks lists, never a container', () => {
  const at = (project, id, fields) => ({ ...t(id, fields), project });
  const n = openCounts([
    at('web', 'i', { kind: 'initiative', status: 'todo' }),
    at('web', 'm', { kind: 'milestone', status: 'todo' }),
    at('web', 'a', { status: 'todo' }),
    at('web', 'b', { status: 'in-progress' }),
    at('web', 'c', { status: 'done' }),
    at('api', 'd', { status: 'landed' }),
  ]);
  assert.deepEqual([...n], [['web', 2]]);
});
