// node --test web/src/panels/overseer/tidy.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { tidy } from './tidy.ts';

let n = 0;
const line = (role, text) => ({ n: ++n, role, text });
const shown = (lines) => tidy(lines).map((l) => `${l.role}${l.refused ? ' (refused)' : ''} ${l.text}`);

test('a refusal with its input marks that call, the newest unmarked one', () => {
  const lines = [
    line('user', 'go'),
    line('tool', 'Read src/app.ts'),
    line('tool', 'Read /etc/hosts'),
    line('tool', 'Read /etc/hosts'),
    line('system', 'Read /etc/hosts: refused, outside the project'),
    line('error', 'PreToolUse:Read hook error: outside the project'),
    line('system', 'Read /etc/hosts: denied, outside the project'),
    line('error', 'outside the project'),
  ];
  assert.deepEqual(shown(lines), [
    'user go',
    'tool Read src/app.ts',
    'tool (refused) Read /etc/hosts',
    'tool (refused) Read /etc/hosts',
  ]);
});

test('no tool line is ever deleted: a refusal no call matches is its own quiet line', () => {
  const lines = [
    line('user', 'what is in progress?'),
    line('tool', 'mcp__dispatch__linear_search {"query":"in progress"}'),
    line('tool', 'mcp__dispatch__linear_search {"query":"secrets"}'),
    // The core's note today names the tool but not the input.
    line('system', 'mcp__dispatch__linear_search: refused, Linear is off for the Overseer'),
    line('error', 'Linear is off for the Overseer'),
    line('assistant', 'Two things are in progress.'),
  ];
  assert.deepEqual(shown(lines), [
    'user what is in progress?',
    'tool mcp__dispatch__linear_search {"query":"in progress"}',
    'tool mcp__dispatch__linear_search {"query":"secrets"}',
    'refusal linear_search',
    'assistant Two things are in progress.',
  ]);
});

test('an allowed call of the same tool with other input is never marked', () => {
  const lines = [
    line('tool', 'Read src/app.ts'),
    line('system', 'Read /etc/hosts: refused, outside the project'),
    line('tool', 'Read /etc/hosts'),
  ];
  assert.deepEqual(shown(lines), ['tool Read src/app.ts', 'refusal Read', 'tool Read /etc/hosts']);
});

test('a denial by the person drops the agent echo', () => {
  const lines = [
    line('user', 'go'),
    line('system', 'mcp__dispatch__linear_search: a person answered deny'),
    line('error', 'A person denied this: deny'),
    line('error', "The Overseer's turn ended before it finished."),
  ];
  assert.deepEqual(
    shown(lines).filter((s) => s.startsWith('error')),
    ["error The Overseer's turn ended before it finished."]
  );
});

test('a failure the agent also said shows once', () => {
  const lines = [
    line('user', 'hi'),
    line('assistant', "You've hit your limit · resets Dec 18, 9pm (America/Denver)"),
    line('error', "You've hit your limit · resets Dec 18, 9pm (America/Denver)"),
  ];
  assert.deepEqual(shown(lines), [
    'user hi',
    "error You've hit your limit · resets Dec 18, 9pm (America/Denver)",
  ]);
});
