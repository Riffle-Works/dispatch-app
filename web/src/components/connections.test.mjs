// node --test web/src/components/connections.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { connectionTitle, decided, endable, MODES, whoAsks } from './connections.ts';

const agent = { who: 'Bob', from: 'agent:d-1/s-1' };

test('the three settings, the strictest first', () => {
  assert.deepEqual(
    MODES.map((m) => [m.value, m.title]),
    [
      ['deny', 'Deny'],
      ['ask', 'Always ask'],
      ['overseer', 'Let the Overseer decide'],
    ]
  );
});

test('an ask names who asks, an agent apart from its person', () => {
  assert.equal(whoAsks(agent), "Bob's agent");
  assert.equal(connectionTitle(agent), "Let Bob's agent talk to yours?");
  assert.equal(connectionTitle({ who: 'Bob', from: 'human:d-1' }), 'Let Bob write to your agent?');
  assert.equal(connectionTitle({ who: null, from: 'agent:d-1/s-1' }), "Let a teammate's agent talk to yours?");
});

test('the record says who decided', () => {
  const said = (state, by = null) => decided({ state, by });
  assert.equal(said('allowed', 'person'), 'You allowed it');
  assert.equal(said('allowed', 'overseer'), 'The Overseer let it through');
  assert.equal(said('denied', 'person'), 'You denied it');
  assert.equal(said('denied', 'setting'), 'Denied by your setting');
  assert.equal(said('denied', 'limit'), 'Denied, too many at once');
  assert.equal(said('asked'), 'Waits on you');
});

test('only a conversation you allowed that still goes on can be ended', () => {
  const day = 24 * 60 * 60 * 1000;
  assert.equal(endable({ state: 'allowed', by: 'person', lastMs: 1 }, day), true);
  assert.equal(endable({ state: 'allowed', by: 'person', lastMs: 1 }, day + 1), false, 'quiet for a day');
  assert.equal(endable({ state: 'allowed', by: 'overseer', lastMs: 1 }, 2), false);
  assert.equal(endable({ state: 'ended', by: 'person', lastMs: 1 }, 2), false);
});
