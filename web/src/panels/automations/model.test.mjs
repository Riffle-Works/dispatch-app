// node --test web/src/panels/automations/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  actOnShown,
  approveParams,
  canDryRun,
  canEdit,
  canRun,
  canSwitch,
  GRANTS,
  isUnknownFingerprint,
  STRONG_GRANTS,
  costWord,
  cronWords,
  firingState,
  grantsWords,
  sections,
  steerWarning,
  triggerExtra,
  triggerOf,
  triggerWords,
  UPDATE_DISPATCH,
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

test('an automation waiting on approval cannot be switched on, run, dry-run or edited', () => {
  for (const rule of [canSwitch, canRun, canDryRun, canEdit]) {
    assert.equal(rule({ approved: false }), false, rule.name);
    assert.equal(rule({ approved: true }), true, rule.name);
  }
});

test('approving sends the fingerprint of the version shown', () => {
  assert.deepEqual(approveParams('p1', { id: 'a1', fingerprint: 'fp-shown', name: 'x' }), {
    project: 'p1',
    automation: 'a1',
    fingerprint: 'fp-shown',
  });
});

/** A fake core: `automation.get` answers `latest`; other calls are recorded,
 *  and refused with `refuse` when given. */
function fakeCore(latest, refuse) {
  const calls = [];
  const call = async (method, params) => {
    calls.push([method, params]);
    if (method === 'automation.get') return { automation: latest };
    if (refuse && 'fingerprint' in params) throw refuse;
    return { ok: true };
  };
  return { call, calls };
}

test('acting on the version shown re-reads it and passes its fingerprint', async () => {
  const core = fakeCore({ id: 'a1', fingerprint: 'fp1' });
  const r = await actOnShown(core.call, 'p1', { id: 'a1', fingerprint: 'fp1' }, 'automation.set', {
    id: 'a1',
    enabled: true,
  });
  assert.equal(r.done, true);
  assert.deepEqual(core.calls, [
    ['automation.get', { project: 'p1', automation: 'a1' }],
    ['automation.set', { id: 'a1', enabled: true, project: 'p1', fingerprint: 'fp1' }],
  ]);
});

test('a version changed since it was shown is not acted on: it comes back for approval', async () => {
  const latest = { id: 'a1', fingerprint: 'fp2', approved: false };
  const core = fakeCore(latest);
  const r = await actOnShown(core.call, 'p1', { id: 'a1', fingerprint: 'fp1' }, 'automation.run', {
    automation: 'a1',
  });
  assert.deepEqual(r, { done: false, latest });
  assert.deepEqual(
    core.calls.map(([m]) => m),
    ['automation.get'],
    'no run after a changed re-read'
  );
});

test('a core that does not take the fingerprint yet is refused: no call goes without it', async () => {
  const refuse =
    '{"error":{"kind":"invalid_params","message":"unknown field `fingerprint`, expected one of `project`"}}';
  const core = fakeCore({ id: 'a1', fingerprint: 'fp1' }, refuse);
  await assert.rejects(
    actOnShown(core.call, 'p1', { id: 'a1', fingerprint: 'fp1' }, 'automation.run', {
      automation: 'a1',
      dryRun: true,
    }),
    { message: UPDATE_DISPATCH }
  );
  assert.deepEqual(
    core.calls.map(([m, p]) => [m, 'fingerprint' in p]),
    [
      ['automation.get', false],
      ['automation.run', true],
    ],
    'no retry without the fingerprint'
  );
});

test('any other refusal is not retried', async () => {
  const core = fakeCore({ id: 'a1', fingerprint: 'fp1' }, 'fingerprint does not match');
  await assert.rejects(
    actOnShown(core.call, 'p1', { id: 'a1', fingerprint: 'fp1' }, 'automation.set', { id: 'a1' })
  );
  assert.equal(core.calls.length, 2);
  assert.equal(isUnknownFingerprint(new Error('unknown field `fingerprint`')), true);
  assert.equal(isUnknownFingerprint('unknown field `name`'), false);
});

const OPEN = [
  'slack.message',
  'pr.reviewComment',
  'pr.opened',
  'pr.merged',
  'task.created',
  'task.triage',
  'task.status',
  'schedule',
];

test('a trigger others can write to, with a strong grant, earns one warning', () => {
  assert.equal(
    steerWarning('slack.message', ['send-as-person']),
    'Anyone who can post in this channel can steer it.'
  );
  for (const on of OPEN)
    for (const g of STRONG_GRANTS)
      assert.match(steerWarning(on, [g]) ?? '', /can steer it\.$/, `${on} + ${g}`);
});

test('every grant the form offers is strong', () => {
  assert.deepEqual([...STRONG_GRANTS].sort(), GRANTS.map((g) => g.kind).sort());
});

test('the nightly triage template warns, so making it takes a second press', () => {
  assert.equal(steerWarning('schedule', ['edit-task']), 'Anyone who can write a task can steer it.');
});

test('no warning without both such a trigger and a strong grant', () => {
  for (const on of OPEN) assert.equal(steerWarning(on, []), null, on);
  assert.equal(steerWarning('nope', ['dispatch']), null);
});
