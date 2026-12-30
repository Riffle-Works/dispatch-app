// node --test web/src/panels/overseer/turn.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { failureOf, firstWords, messageStates, resetsOf, retryHow } from './turn.ts';

let n = 0;
const line = (role, text = 'x', at = 0, delivered = true) => ({ n: ++n, role, text, atMs: at, delivered });

test('a usage limit says when it resets, from an epoch or from its own words', () => {
  const epoch = Math.floor(new Date(2026, 11, 18, 21, 0).getTime() / 1000);
  assert.equal(failureOf(`Claude AI usage limit reached|${epoch}`).words, 'Out of usage. Resets Dec 18, 9 PM.');
  assert.equal(failureOf("You've hit your weekly limit · resets Dec 18, 9pm (America/Denver)").words, 'Out of usage. Resets Dec 18, 9pm.');
  assert.equal(failureOf('5-hour limit reached').words, 'Out of usage.');
  assert.equal(failureOf('5-hour limit reached').kind, 'out-of-usage');
  assert.equal(resetsOf('nothing here'), null);
});

test('sign-in, overload and other failures read plainly, without ids', () => {
  assert.equal(failureOf('Invalid API key · Please run /login').kind, 'signed-out');
  assert.equal(failureOf('API Error: 529 overloaded').kind, 'busy');
  assert.equal(failureOf("The Overseer's turn ended before it finished. (t-1a2b3c4d)").words, "The Overseer's turn ended before it finished.");
  assert.equal(failureOf('').words, 'It failed.');
});

test('a reply answers every message before it; an error fails them and is said under them', () => {
  const a = line('user');
  const b = line('user');
  const reply = line('assistant');
  const c = line('user');
  const err = line('error', 'Claude AI usage limit reached');
  const { states, said } = messageStates([a, b, reply, c, err], { state: 'idle' }, 1e9);
  assert.equal(states.get(a.n).kind, 'answered');
  assert.equal(states.get(b.n).kind, 'answered');
  assert.deepEqual(states.get(c.n), { kind: 'failed', failure: { kind: 'out-of-usage', words: 'Out of usage.' } });
  assert.deepEqual([...said], [err.n]);
});

test('an error with no message waiting on it is left to the chat', () => {
  const reply = line('assistant');
  const err = line('error', 'boom');
  const { said } = messageStates([reply, err], { state: 'idle' }, 1e9);
  assert.equal(said.size, 0);
});

test('a message with no outcome yet follows the conversation', () => {
  const u = line('user', 'hello', 1000);
  const queued = line('user', 'and this', 1000, false);
  const at = (state, extra = {}) => messageStates([u, queued], { state, ...extra }, 2000).states;
  assert.equal(at('thinking').get(u.n).kind, 'thinking');
  assert.equal(at('thinking').get(queued.n).kind, 'queued');
  assert.deepEqual(at('waiting', { waitingOn: 'm-1' }).get(u.n), { kind: 'waiting', gate: 'm-1' });
  assert.equal(at('idle', { signedOut: true }).get(u.n).failure.kind, 'signed-out');
  assert.equal(at('idle').get(u.n).kind, 'sent');
  // Never silent: past the grace, nothing running and nothing said is unanswered.
  assert.equal(messageStates([u], { state: 'idle' }, 1000 + 6000).states.get(u.n).kind, 'unanswered');
  assert.equal(messageStates([u], null, 1000 + 6000).states.get(u.n).kind, 'unanswered');
});

test('try again starts the waiting turn, or says a taken line again', () => {
  assert.equal(retryHow({ delivered: false }), 'retry');
  assert.equal(retryHow({ delivered: true }), 'say');
});

test("out of usage: the core's reset time wins, a message no turn took fails too, and Try again resumes", () => {
  const resetsAtMs = new Date(2026, 11, 18, 16, 0).getTime();
  const out = { state: 'idle', outOfUsage: { failedAtMs: 0, resetsAtMs } };
  const u = line('user', 'land it', 0);
  const err = line('error', "You've hit your limit · resets 4pm (Europe/Berlin)");
  const now = new Date(2026, 11, 18, 13, 0).getTime();
  const { states } = messageStates([u, err], out, now);
  assert.equal(states.get(u.n).failure.words, 'Out of usage. Resets 4 PM.');
  const later = line('user', 'again', now - 60_000);
  const after = messageStates([u, err, later], out, now).states.get(later.n);
  assert.deepEqual(after, { kind: 'failed', failure: { kind: 'out-of-usage', words: 'Out of usage. Resets 4 PM.' } });
  assert.equal(retryHow({ delivered: true }, out), 'retry');
  assert.equal(retryHow({ delivered: true }, { outOfUsage: null }), 'say');
});

test("the Overseer's mark goes beside its first words after each message of yours", () => {
  const list = ['says', 'you', 'steps', 'says', 'card', 'says', 'you', 'says'].map((kind, i) => ({ key: `l-${i}`, kind }));
  assert.deepEqual([...firstWords(list)], ['l-0', 'l-3', 'l-7']);
});
