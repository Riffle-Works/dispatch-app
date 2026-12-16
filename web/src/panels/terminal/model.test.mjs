// node --test web/src/panels/terminal/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { defaultProject, nextTab, projectAt, tabTitle } from './model.ts';

const projects = [
  { id: 'p-a', name: 'App', path: '/src/app' },
  { id: 'p-b', name: 'Core', path: '/src/core' },
  { id: 'p-c', name: 'Docs' },
];

test('a new terminal starts in the first preferred project that exists', () => {
  assert.equal(defaultProject(projects, ['p-gone', null, 'p-b', 'p-a'])?.id, 'p-b');
  assert.equal(defaultProject(projects, [undefined, null]), undefined);
  assert.equal(defaultProject([], ['p-a']), undefined);
});

test('a terminal belongs to the project whose folder it is in, exactly', () => {
  assert.equal(projectAt(projects, '/src/core')?.id, 'p-b');
  assert.equal(projectAt(projects, '/src/core/worktrees/r-1'), undefined);
  assert.equal(projectAt(projects, ''), undefined);
  assert.equal(projectAt(projects, undefined), undefined);
});

test("a tab reads the person's name, then its own, then its project's, then its program", () => {
  const shell = { id: 't-1', name: null, argv: ['/bin/zsh'], cwd: '/src/app' };
  assert.equal(tabTitle(shell, {}, projects), 'App');
  assert.equal(tabTitle(shell, { 't-1': 'logs' }, projects), 'logs');
  assert.equal(tabTitle({ ...shell, name: 'agent' }, {}, projects), 'agent');
  assert.equal(tabTitle({ ...shell, cwd: '/tmp' }, {}, projects), 'zsh');
  assert.equal(tabTitle({ ...shell, cwd: '/tmp', argv: ['/bin/sh', '-c', 'make'] }, {}, projects), 'sh -c make');
  assert.equal(tabTitle({ ...shell, cwd: '/tmp', argv: [] }, {}, projects), 'Terminal');
});

test('closing a tab shows its right neighbour, else its left, else nothing', () => {
  assert.equal(nextTab(['a', 'b', 'c'], 'b'), 'c');
  assert.equal(nextTab(['a', 'b', 'c'], 'c'), 'b');
  assert.equal(nextTab(['a', 'b', 'c'], 'a'), 'b');
  assert.equal(nextTab(['a'], 'a'), null);
  assert.equal(nextTab(['a', 'b'], 'x'), 'a');
});
