// node --test web/src/lib/names.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { choiceLabel, collapse, gateSays, legacyLive, plainTodo, sessionName, taskName } from './names.ts';

test('a session goes by its task, its words, its project, then its folder, never its id', () => {
  const s = {
    id: 'claude-code-7c33db',
    client: 'claude-code',
    cwd: '/Users/me/Sites/dispatch-app',
    label: 'Fix login',
  };
  assert.equal(sessionName(s, { task: 'APP-3 Edit every field' }), 'APP-3 Edit every field');
  assert.equal(sessionName(s), 'Fix login');
  const bare = { ...s, label: null };
  assert.equal(sessionName(bare, { project: 'web' }), 'web');
  assert.equal(sessionName(bare), 'dispatch-app');
  assert.equal(sessionName({ id: 'claude-ai-694d6b', client: 'claude-ai' }), 'Claude');
  assert.equal(sessionName({ id: 't3' }), 'A session');
});

test('a task goes by its key and title', () => {
  assert.equal(taskName('APP-3', 'Edit every field'), 'APP-3 Edit every field');
  assert.equal(taskName(null, 'Edit every field'), 'Edit every field');
  assert.equal(taskName(null, ''), null);
});

test('a gate says what its tool wants to do', () => {
  assert.equal(gateSays('Bash', 'cargo test'), 'cargo test');
  // A gate's command is never cut: the tail is what gets approved too.
  const long = `${'echo ok; '.repeat(30)}rm -rf ~`;
  assert.equal(gateSays('Bash', long), long);
  assert.equal(gateSays('Edit', 'src/a.ts'), 'Edit src/a.ts');
  assert.equal(gateSays('mcp__dispatch__task_create', 'x'), 'Use task_create: x');
  assert.equal(choiceLabel('approve-session'), 'Approve for session');
});

test('the same run failing three times is one row with a count', () => {
  const rows = [
    { kind: 'failed', task: 't-1', at: 1 },
    { kind: 'failed', task: 't-1', at: 3 },
    { kind: 'failed', task: 't-1', at: 2 },
    { kind: 'failed', task: 't-2', at: 1 },
  ];
  const out = collapse(
    rows,
    (r) => `${r.kind}:${r.task}`,
    (r) => r.at
  );
  assert.equal(out.length, 2);
  assert.equal(out[0].count, 3);
  assert.equal(out[0].row.at, 3, 'keeps the newest');
});

test('old id-only report lines about sessions and runs drop out of notifications', () => {
  assert.equal(legacyLive('Session claude-code-7c33db has gone quiet: this machine has not heard'), false);
  assert.equal(legacyLive('Session claude-ai-c8f309 ended.'), false);
  assert.equal(legacyLive('Run r-c96e60d7 on task t-30046c1c (project p-939854) failed.'), false);
  assert.equal(legacyLive('Device dev-1 left team acme.'), true);
});

test("an item's line reads without ids", () => {
  const todo =
    'Run r-6b81c984 on task STO-4 (project p-b9043e) passed its checks and has no pull request. Answer: merge, or dismiss.';
  assert.equal(
    plainTodo(todo, { key: 'STO-4', title: 'Add a receipt email', project: 'Storefront web' }),
    'The run on STO-4 Add a receipt email in Storefront web passed its checks and has no pull request.'
  );
  // Without names, the ids go and the words stay.
  assert.equal(
    plainTodo('Run r-6b81c984 on task t-5653de29 (project p-b9043e) failed.'),
    'The run on the task failed.'
  );
  assert.equal(plainTodo('May I push to main?'), 'May I push to main?');
});

test('an address reads as a person or a program, never a session id', async () => {
  const { actorName } = await import('./names.ts');
  assert.equal(actorName('human:wyat'), 'wyat');
  assert.equal(actorName('agent:me/claude-code-214a7d'), 'Claude Code');
  assert.equal(actorName('agent:me/214a7d'), 'An agent');
  assert.equal(actorName('agent:codex'), 'Codex');
  assert.equal(actorName(null), 'Someone');
});
