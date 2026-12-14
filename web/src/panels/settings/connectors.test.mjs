// node --test web/src/panels/settings/connectors.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { about, gets, pick, replace, turned, where } from './connectors-model.ts';

const c = (name, more = {}) => ({
  name,
  source: 'user',
  definedIn: '~/.claude.json',
  transport: 'stdio',
  gets: ['runs'],
  runAgents: ['claude'],
  chosen: false,
  available: true,
  hides: [],
  ...more,
});

test('each place reads in words, a plugin by its own name', () => {
  assert.equal(where(c('a')), 'Claude Code');
  assert.equal(where(c('a', { source: 'project', definedIn: '.mcp.json' })), 'Project');
  assert.equal(where(c('a', { source: 'codex' })), 'Codex');
  assert.equal(
    where(c('a', { source: 'plugin', definedIn: 'linear@claude-plugins-official' })),
    'Plugin: linear'
  );
  assert.equal(where(c('a', { source: 'plugin', definedIn: '' })), 'Plugin');
  assert.equal(where(c('a', { source: 'account' })), 'claude.ai');
});

test('the note follows where it is', () => {
  assert.equal(about(c('a')), 'Claude Code');
  assert.equal(
    about(c('a', { source: 'codex', note: 'Only Codex runs get it.' })),
    'Codex. Only Codex runs get it.'
  );
});

test('a set replaces only its own server', () => {
  const list = [c('a'), c('b')];
  const next = replace(list, c('b', { gets: ['runs', 'overseer'], chosen: true }));
  assert.equal(next[0], list[0]);
  assert.equal(gets(next[1], 'overseer'), true);
  assert.equal(next.length, 2);
});

test('a switch turns one side and leaves the other', () => {
  const on = turned(c('a'), 'overseer', true);
  assert.equal(gets(on, 'runs'), true);
  assert.equal(gets(on, 'overseer'), true);
  const off = turned(on, 'runs', false);
  assert.deepEqual(off.gets, ['overseer']);
  assert.deepEqual(turned(off, 'overseer', true).gets, ['overseer'], 'no duplicate');
});

test('the picked project stays while it exists', () => {
  assert.equal(pick(['p1', 'p2'], 'p2'), 'p2');
  assert.equal(pick(['p1', 'p2'], 'gone'), 'p1');
  assert.equal(pick(['p1'], null), 'p1');
  assert.equal(pick([], 'p1'), null);
});
