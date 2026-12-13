// node --test web/src/panels/overseer/typing.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { nextTyping } from './typing.ts';

const typing = (conversation, text) => ({ kind: 'overseer.typing', params: { conversation, text } });
const line = (conversation, role) => ({
  kind: 'overseer.line',
  params: { conversation, line: { n: 1, role, text: 'Done.', atMs: 1 } },
});
const changed = (id, state) => ({ kind: 'overseer.changed', params: { conversation: { id, state } } });

test('each typing event sets its conversation, and an empty one clears it', () => {
  let t = nextTyping({}, typing('o-1', 'Look'));
  t = nextTyping(t, typing('o-1', 'Looking at'));
  t = nextTyping(t, typing('o-2', 'Hi'));
  assert.deepEqual(t, { 'o-1': 'Looking at', 'o-2': 'Hi' });
  assert.deepEqual(nextTyping(t, typing('o-1', '')), { 'o-2': 'Hi' });
});

test('the next assistant line clears it, other lines do not', () => {
  const t = { 'o-1': 'Looking at' };
  assert.equal(nextTyping(t, line('o-1', 'tool')), t);
  assert.equal(nextTyping(t, line('o-2', 'assistant')), t);
  assert.deepEqual(nextTyping(t, line('o-1', 'assistant')), {});
});

test('leaving thinking clears it', () => {
  const t = { 'o-1': 'Looking at' };
  assert.equal(nextTyping(t, changed('o-1', 'thinking')), t);
  assert.deepEqual(nextTyping(t, changed('o-1', 'idle')), {});
});

test('nothing changes on other or malformed events', () => {
  const t = { 'o-1': 'Looking at' };
  assert.equal(nextTyping(t, { kind: 'task.changed', params: {} }), t);
  assert.equal(nextTyping(t, { kind: 'overseer.typing', params: { conversation: 'o-1' } }), t);
  assert.equal(nextTyping(t, typing('o-1', 'Looking at')), t);
});
