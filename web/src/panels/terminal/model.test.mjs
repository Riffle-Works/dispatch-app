// node --test web/src/panels/terminal/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DOCK_MIN,
  defaultProject,
  dockWidth,
  isYours,
  nextTab,
  PAGE_MIN,
  projectAt,
  tabsOf,
  tabTitle,
  withFresh,
} from './model.ts';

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

test("a tab reads the person's name, then its own, then its command, then its project's, then its program", () => {
  const shell = { id: 't-1', name: null, argv: ['/bin/zsh'], cwd: '/src/app' };
  assert.equal(tabTitle(shell, {}, projects), 'App');
  assert.equal(tabTitle(shell, { 't-1': 'logs' }, projects), 'logs');
  assert.equal(tabTitle({ ...shell, name: 'agent' }, {}, projects), 'agent');
  assert.equal(tabTitle({ ...shell, cwd: '/tmp' }, {}, projects), 'zsh');
  assert.equal(tabTitle({ ...shell, cwd: '/tmp', argv: ['/bin/sh', '-c', 'make'] }, {}, projects), 'make');
  assert.equal(tabTitle({ ...shell, cwd: '/tmp', argv: [] }, {}, projects), 'Terminal');
});

test('closing a tab shows its right neighbour, else its left, else nothing', () => {
  assert.equal(nextTab(['a', 'b', 'c'], 'b'), 'c');
  assert.equal(nextTab(['a', 'b', 'c'], 'c'), 'b');
  assert.equal(nextTab(['a', 'b', 'c'], 'a'), 'b');
  assert.equal(nextTab(['a'], 'a'), null);
  assert.equal(nextTab(['a', 'b'], 'x'), 'a');
});

const term = (id, over = {}) => ({
  id,
  name: null,
  argv: ['/bin/zsh'],
  cwd: '/src/app',
  state: 'live',
  startedAtMs: 1,
  parent: null,
  ...over,
});

test("an agent's terminal is never the person's: its session's, its run's, or a shell on its page", () => {
  const agents = [
    term('a', { argv: ['claude', '--resume', 'x'], name: 'fix-login' }),
    term('b', { argv: ['codex'], name: 'r-1-work1' }),
    term('c', { argv: ['claude', '-p'], name: 'o-1-turn3' }),
    term('d', { name: 's-1.shell.1' }),
    term('e', { argv: ['claude'], name: 's-1.side' }),
    term('f', { parent: 's-1' }),
    term('g', { argv: ['/bin/sh', '-c', 'make'] }),
  ];
  for (const t of agents) assert.equal(isYours(t, {}), false, t.id);
  assert.deepEqual(tabsOf(agents, { started: {}, kept: new Set(['a', 'g']), closed: new Set() }), []);
});

test("the person's are their shells, what the app started for them, and a conversation's commands", () => {
  assert.equal(isYours(term('t1'), {}), true);
  assert.equal(isYours(term('t1', { argv: ['/bin/zsh', '-l'] }), {}), true);
  for (const exe of ['C:\\Windows\\System32\\cmd.exe', 'C:\\Program Files\\PowerShell\\7\\pwsh.exe', 'powershell.exe', '/opt/homebrew/bin/nu'])
    assert.equal(isYours(term('t1', { argv: [exe] }), {}), true, exe);
  const script = term('t2', { argv: ['/bin/sh', '-c', 'make'], startedAtMs: 5 });
  assert.equal(isYours(script, { t2: 5 }), true);
  assert.equal(isYours(script, { t2: 4 }), false, 'the id came round again');
  assert.equal(isYours({ ...script, conversation: 'o-1' }, {}), true);
});

test('a shell leaves the tabs when it ends; a command stays to be read until closed', () => {
  const all = [term('shell', { state: 'ended' }), term('cmd', { state: 'ended', argv: ['/bin/sh', '-c', 'ls'] }), term('x')];
  const at = { started: { cmd: 1 }, kept: new Set(['cmd']), closed: new Set() };
  assert.deepEqual(tabsOf(all, at).map((t) => t.id), ['cmd', 'x']);
  assert.deepEqual(tabsOf(all, { ...at, closed: new Set(['cmd']) }).map((t) => t.id), ['x']);
});

test('a terminal just started is listed once', () => {
  assert.deepEqual(withFresh([term('a')], [term('a'), term('b')]).map((t) => t.id), ['a', 'b']);
});

test('the panel never takes the page below its least width, nor goes below its own', () => {
  assert.equal(dockWidth(1400, 520), 520);
  assert.equal(dockWidth(900, 520), 900 - PAGE_MIN);
  assert.equal(dockWidth(600, 520), DOCK_MIN);
  assert.equal(dockWidth(0, 520), 520);
});
