// node --test web/src/panels/sessions/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { openTarget, rowsOf } from './model.ts';

const session = (id, more = {}) => ({
  id,
  address: `agent:me/${id}`,
  kind: 'agent',
  client: 'claude-code',
  label: null,
  terminal: null,
  cwd: '/work',
  state: null,
  status: null,
  observed: null,
  startedAtMs: 1,
  endedAtMs: null,
  waitingOn: null,
  ...more,
});

test('a Claude Code session attached over MCP (no terminal, no run) opens its session page', () => {
  // 1.0.9: this row had no click handler at all, so clicking, double-clicking and Return did nothing.
  const [m] = rowsOf([session('claude-code-214a7d', { state: 'stalled' })], [], [], []);
  assert.deepEqual(openTarget(m), { view: 'session', args: { session: 'claude-code-214a7d' } });
});

test('every own session opens something', () => {
  const ss = [
    session('a'),
    session('b', { state: 'ended' }),
    session('t1', { kind: 'terminal', client: null, terminal: 't1', state: 'ended' }),
    session('c', { state: 'blocked', waitingOn: 'm-1' }),
  ];
  for (const m of rowsOf(ss, [], [], [])) assert.notEqual(openTarget(m), null, m.s.id);
});

test('a terminal session opens its terminal', () => {
  const [m] = rowsOf([session('t1', { kind: 'terminal', terminal: 't1' })], [], [], []);
  assert.deepEqual(openTarget(m), { view: 'terminal', args: { terminal: 't1' } });
});

test("a run's session opens the run page, keeping its terminal", () => {
  const runs = [{ id: 'r-1', task: 'x', project: 'p', session: 't3' }];
  const [m] = rowsOf([session('t3', { terminal: 't3' })], [], [], runs);
  assert.deepEqual(openTarget(m), { view: 'run', args: { run: 'r-1', terminal: 't3' } });
});

test("a teammate's session opens its task, or nothing when the task isn't here", () => {
  const task = { id: 'k', project: 'p', fields: { title: 'K' } };
  const [with_] = rowsOf([session('s', { remote: true, task: 'k' })], [], [task], []);
  assert.deepEqual(openTarget(with_), { view: 'task', args: { project: 'p', id: 'k' } });
  const [without] = rowsOf([session('s', { remote: true, task: 'gone' })], [], [], []);
  assert.equal(openTarget(without), null);
});

test("a session's shells get the first free `<session>.shell.<n>` name", async () => {
  const { nextShellName, isShellOf } = await import('./model.ts');
  assert.equal(nextShellName('codex-1', []), 'codex-1.shell.1');
  const ts = [
    { name: 'codex-1.shell.1', state: 'live' },
    { name: 'codex-1.shell.2', state: 'ended' },
  ];
  assert.equal(nextShellName('codex-1', ts), 'codex-1.shell.2');
  assert.ok(isShellOf('codex-1', ts[0]));
  assert.ok(!isShellOf('codex-10', ts[0]));
});

test('a session reads by its program, folder and words, under its project, never its id', () => {
  const projects = [
    { id: 'p-1', name: 'dispatch-app', path: '/Users/me/Sites/dispatch-app' },
    { id: 'p-2', name: 'web', path: '/Users/me/Sites/dispatch-app/web' },
  ];
  const s = session('claude-code-7c33db', {
    cwd: '/Users/me/Sites/dispatch-app/web/src',
    label: 'Fix login',
  });
  const [m] = rowsOf([s], [], [], [], projects);
  assert.equal(m.title, 'Claude Code · src · Fix login');
  assert.equal(m.project, 'web', 'the deepest project holds it');
  const [run] = rowsOf(
    [session('t9')],
    [],
    [{ id: 't-1', project: 'p-1', key: 'APP-3', fields: { title: 'Edit every field' } }],
    [{ id: 'r-1', task: 't-1', project: 'p-1', session: 't9' }],
    projects
  );
  assert.equal(run.title, 'APP-3 Edit every field');
  assert.equal(run.project, 'dispatch-app');
});
