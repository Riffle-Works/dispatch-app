// node --test web/src/panels/overseer/delegation.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { exchangeOf, foldAnswer } from './delegation.ts';

const ask = (n, conversation, text) => ({ n, role: 'ask', text, atMs: n, refs: { project: 'p-1', conversation, line: 3 } });

test('in Main an ask goes to a project and its answer folds into it', () => {
  const a = exchangeOf(ask(1, 'o-web', 'rebase APP-3'), true);
  const b = exchangeOf(ask(2, 'o-core', 'check CORE-9'), true);
  assert.equal(a.side, 'to');
  const answer = { n: 3, role: 'answer', text: 'Rebased.', atMs: 3, refs: { project: 'p-1', conversation: 'o-web', line: 3 } };
  assert.ok(foldAnswer([a, b], answer));
  assert.equal(a.reply, 'Rebased.');
  assert.equal(b.reply, null);
  assert.ok(!foldAnswer([a, b], { ...answer, refs: { conversation: 'o-gone' } }), 'no exchange: shown on its own');
});

test('in a project the ask came from Main, and other lines are no exchange', () => {
  assert.equal(exchangeOf(ask(1, 'o-main', 'rebase'), false).side, 'from');
  assert.equal(exchangeOf({ n: 2, role: 'user', text: 'hi', atMs: 0 }, false), null);
});
