// node --test web/src/panels/overseer/tools.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { stepsLine, toolPhrase, toolReads } from './tools.ts';

test('known tools read as phrases, unknown ones as words', () => {
  assert.equal(toolPhrase('overseer_attention'), 'Checked what needs you');
  assert.equal(toolPhrase('mcp__dispatch__overseer_dispatch'), 'Dispatched');
  assert.equal(toolPhrase('overseer_new_thing'), 'New thing');
  assert.equal(toolPhrase('mcp__github__list_pull_requests'), 'List pull requests');
  assert.equal(toolPhrase('Read'), 'Read');
});

test('lookups fold into one count; actions and failures stay', () => {
  assert.ok(toolReads('overseer_stuck'));
  assert.ok(!toolReads('overseer_dispatch'));
  const line = stepsLine([
    { name: 'overseer_attention', failed: false },
    { name: 'overseer_stuck', failed: false },
    { name: 'overseer_dispatch', failed: false },
    { name: 'overseer_dispatch', failed: false },
    { name: 'overseer_edit_task', failed: true },
  ]);
  assert.deepEqual(line.did, ['Dispatched']);
  assert.deepEqual(line.failed, ['Edited a task']);
  assert.equal(line.checked, 'Checked 2 things');
  assert.equal(stepsLine([{ name: 'overseer_attention', failed: false }]).checked, 'Checked what needs you');
});

test('a tool named like an object key is no known tool', () => {
  assert.equal(toolPhrase('constructor'), 'Constructor');
  assert.equal(toolPhrase('mcp__x__toString'), 'Tostring');
  assert.ok(!toolReads('constructor'));
});
