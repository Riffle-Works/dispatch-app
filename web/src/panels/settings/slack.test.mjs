// node --test web/src/panels/settings/slack.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { offered, standing, toggled, unsaid, watched, wrongToken } from './slack-model.ts';

const s = (more = {}) => ({
  connected: true,
  channels: ['C1'],
  names: [{ id: 'C1', name: 'bugs' }],
  canReply: true,
  replies: true,
  replied: [],
  state: 'connected',
  ...more,
});

test('the page shows only once turned on, or when connected already', () => {
  assert.equal(offered({}, false), false);
  assert.equal(offered({ slack: 'yes' }, false), false);
  assert.equal(offered({ slack: true }, false), true);
  assert.equal(offered({}, true), true);
});

test('how it stands reads in plain words', () => {
  assert.deepEqual(standing(s()), { say: 'Connected.', bad: false });
  assert.equal(standing(s({ state: undefined })).say, 'Connecting…');
  assert.equal(
    standing(s({ state: 'reconnecting: Slack closed the socket' })).say,
    'Reconnecting. Slack closed the socket.'
  );
  assert.deepEqual(standing(s({ state: 'stopped: Slack refused the app token: token_revoked' })), {
    say: 'Slack refused the app token: token_revoked. Connect again with new tokens.',
    bad: true,
  });
  assert.equal(standing(s({ problem: 'a message was not filed: x' })).say, 'A message was not filed: x.');
});

test('channels go by name, by id when Slack gave none', () => {
  assert.equal(watched(s()), '#bugs');
  assert.equal(watched(s({ channels: ['C1', 'C2'] })), '#bugs and C2');
});

test('a token in the wrong field is said before Slack is asked', () => {
  assert.equal(wrongToken('xapp-1', ' xoxb-1'), null);
  assert.equal(wrongToken('xoxb-1', ''), 'The app token starts with xapp-.');
  assert.equal(wrongToken('', 'xapp-1'), 'The bot token starts with xoxb-.');
});

test('a channel turns on and off', () => {
  assert.deepEqual(toggled(['C1'], 'C2'), ['C1', 'C2']);
  assert.deepEqual(toggled(['C1', 'C2'], 'C1'), ['C2']);
});

test('a reply that did not get there is found', () => {
  const sent = { task: 't-1', state: 'sent' };
  const failed = { task: 't-2', state: 'failed', error: 'no' };
  assert.equal(unsaid(s({ replied: [sent] })), null);
  assert.equal(unsaid(s({ replied: [sent, failed] })), failed);
});
