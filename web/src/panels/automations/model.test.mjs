// node --test web/src/panels/automations/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  approveParams,
  canRun,
  canSwitch,
  costWord,
  cronWords,
  firingState,
  grantsWords,
  sections,
  steerWarning,
  triggerExtra,
  triggerOf,
  triggerWords,
  touched,
} from './model.ts';

test('the three templates read as words', () => {
  assert.equal(triggerWords({ on: 'schedule', cron: '0 2 * * *' }), 'Daily at 02:00 UTC');
  assert.equal(triggerWords({ on: 'schedule', cron: '0 * * * *' }), 'Hourly');
  assert.equal(triggerWords({ on: 'task.status' }), 'A task changes status');
});

test('a cron reads as words when it has a common shape, else as written', () => {
  assert.equal(cronWords('30 9 * * 1-5'), 'Weekdays at 09:30 UTC');
  assert.equal(cronWords('0 17 * * 5'), 'Fridays at 17:00 UTC');
  assert.equal(cronWords('15 * * * *'), 'Hourly at :15');
  assert.equal(cronWords('*/5 * * * *'), '*/5 * * * * UTC');
  assert.equal(cronWords('0 2 1 * *'), '0 2 1 * * UTC');
});

test('event triggers read as what happens', () => {
  assert.equal(triggerWords({ on: 'task.status', to: 'done' }), 'A task moves to done');
  assert.equal(triggerWords({ on: 'pr.merged' }), 'A pull request merges');
  assert.equal(triggerWords({ on: 'what' }), 'Unknown trigger');
  assert.equal(triggerWords(null), 'Unknown trigger');
});

test('the form makes a trigger only once what it needs is there', () => {
  assert.deepEqual(triggerOf('schedule', ' 0 2 * * * '), { on: 'schedule', cron: '0 2 * * *' });
  assert.equal(triggerOf('schedule', '0 2 *'), null);
  assert.deepEqual(triggerOf('task.status', ''), { on: 'task.status' });
  assert.deepEqual(triggerOf('task.status', 'done'), { on: 'task.status', to: 'done' });
  assert.equal(triggerOf('slack.message', ''), null);
  assert.deepEqual(triggerOf('pr.opened', 'ignored'), { on: 'pr.opened' });
  assert.equal(triggerOf('nope', ''), null);
  assert.equal(triggerExtra({ on: 'schedule', cron: '0 2 * * *' }), '0 2 * * *');
});

test('no grants means it asks for everything', () => {
  assert.equal(grantsWords([]), 'Asks before every action');
  assert.equal(grantsWords(['edit-task', 'requeue']), 'Edit tasks, Requeue tasks');
});

test('cost is a word, never dollars', () => {
  assert.equal(costWord(0), null);
  assert.equal(costWord(0.04), 'Low cost');
  assert.equal(costWord(0.8), 'Medium cost');
  assert.equal(costWord(3), 'High cost');
});

const firing = (extra) => ({
  id: 'f',
  why: 'schedule',
  dry: false,
  manual: false,
  state: 'done',
  atMs: 0,
  changed: [],
  asked: [],
  planned: [],
  costUsd: 0,
  ...extra,
});
const step = (summary, state = 'done') => ({ action: `a-${summary}`, kind: 'edit-task', summary, state });

test('a firing shows only the sections it has', () => {
  const f = firing({ changed: [step('Retitled')], asked: [step('Dispatch it', 'queued')] });
  assert.deepEqual(
    sections(f).map((s) => s.title),
    ['Changed', 'Asked you']
  );
  assert.deepEqual(
    sections(firing({ dry: true, planned: [step('x', 'planned')] })).map((s) => s.title),
    ['Would do']
  );
  assert.deepEqual(sections(firing({})), []);
});

test('a firing state is one word', () => {
  assert.equal(firingState({ state: 'running', dry: true }), 'Running');
  assert.equal(firingState({ state: 'done', dry: true }), 'Dry run');
  assert.equal(firingState({ state: 'done', dry: false }), 'Done');
  assert.equal(firingState({ state: 'failed', dry: false }), 'Failed');
});

test('actions map to the tasks and runs they touched', () => {
  const t = touched([{ id: 'a1', tasks: ['t1'], runs: ['r1'] }]);
  assert.deepEqual(t.get('a1'), { tasks: ['t1'], runs: ['r1'] });
  assert.equal(t.get('a2'), undefined);
});

test('an automation waiting on approval cannot be switched on or run', () => {
  assert.equal(canSwitch({ approved: false }), false);
  assert.equal(canRun({ approved: false }), false);
  assert.equal(canSwitch({ approved: true }), true);
  assert.equal(canRun({ approved: true }), true);
});

test('approving sends the fingerprint of the version shown', () => {
  assert.deepEqual(approveParams('p1', { id: 'a1', fingerprint: 'fp-shown', name: 'x' }), {
    project: 'p1',
    automation: 'a1',
    fingerprint: 'fp-shown',
  });
});

test('other people’s text with a strong grant earns one warning', () => {
  assert.equal(
    steerWarning('slack.message', ['edit-task', 'send-as-person']),
    'Anyone who can post in this channel can steer it.'
  );
  for (const on of ['pr.reviewComment', 'pr.opened', 'task.created'])
    for (const g of [
      'send-as-person',
      'start-run',
      'dispatch',
      'message-run',
      'send-back',
      'clean-worktrees',
    ])
      assert.match(steerWarning(on, [g]) ?? '', /can steer it\.$/, `${on} + ${g}`);
});

test('no warning without both an open trigger and a strong grant', () => {
  assert.equal(steerWarning('slack.message', ['edit-task', 'create-task']), null);
  assert.equal(steerWarning('slack.message', []), null);
  assert.equal(steerWarning('schedule', ['dispatch', 'send-as-person']), null);
  assert.equal(steerWarning('task.status', ['start-run']), null);
  assert.equal(steerWarning('pr.merged', ['send-back']), null);
});
