// node --test web/src/panels/overseer/replies.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { offered } from './replies.ts';

const asks = { role: 'assistant', replies: ['Start both', 'Only LOG-1'] };

test('the last question offers its replies, past tool and system lines', () => {
  assert.deepEqual(offered([{ role: 'user' }, asks, { role: 'tool' }], 'idle'), ['Start both', 'Only LOG-1']);
});

test('they go once the person answers, or the Overseer says more', () => {
  assert.deepEqual(offered([asks, { role: 'user' }], 'idle'), []);
  assert.deepEqual(offered([asks, { role: 'assistant' }], 'idle'), []);
});

test('none while it thinks, when it ended, or from an older core', () => {
  assert.deepEqual(offered([asks], 'thinking'), []);
  assert.deepEqual(offered([asks], 'ended'), []);
  assert.deepEqual(offered([{ role: 'assistant' }], 'idle'), []);
  assert.deepEqual(offered([], null), []);
});
