// node --test web/src/panels/task/mail.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mentions } from './mail.ts';

const item = (message, delivery = { recipient: 'human:me' }) => ({ message, delivery });

test('mail mentions a task in its body, addresses or data', () => {
  assert.ok(mentions(item({ body: 'Look at t-1a2b please' }), 't-1a2b'));
  assert.ok(mentions(item({ body: '', from: 'task:t-1a2b' }), 't-1a2b'));
  assert.ok(mentions(item({ body: '', to: ['human:me', 'task:t-1a2b'] }), 't-1a2b'));
  assert.ok(mentions(item({ body: '', data: { gate: { task: 't-1a2b' } } }), 't-1a2b'));
  assert.ok(mentions(item({ body: '' }, { recipient: 'task:t-1a2b' }), 't-1a2b'));
});

test('mail about other tasks does not', () => {
  assert.ok(!mentions(item({ body: 'Look at t-9999', to: ['human:me'], data: { n: 1 } }), 't-1a2b'));
  assert.ok(!mentions({ message: null }, 't-1a2b'));
});
