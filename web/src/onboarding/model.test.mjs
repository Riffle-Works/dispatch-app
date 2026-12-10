// node --test web/src/onboarding/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  agentPrompt,
  agentRows,
  allInstalled,
  bannerOnScreen,
  isStep,
  nextStep,
  prevStep,
  spotlight,
  welcomeOnLaunch,
} from './model.ts';

test('steps run splash to done, and back stops at the welcome', () => {
  assert.equal(nextStep('splash'), 'welcome');
  assert.equal(nextStep('phone'), 'done');
  assert.equal(nextStep('done'), 'done');
  assert.equal(prevStep('look'), 'welcome');
  assert.equal(prevStep('welcome'), 'welcome');
  assert.ok(isStep('agents'));
  assert.ok(!isStep('board'));
});

const row = (client, more = {}) => ({ client, detected: false, configured: false, current: false, ...more });

test('an agent reads as installed only with this core, and missing ones do not count', () => {
  const rows = agentRows([
    row('claude-code', { detected: true, configured: true, current: true }),
    row('codex', { detected: true, configured: true, current: false, command: '/old/dispatch' }),
    row('cursor', { detected: true }),
    row('claude-desktop'),
  ]);
  assert.deepEqual(
    rows.map((r) => [r.title, r.state]),
    [
      ['Claude Code', 'installed'],
      ['Codex', 'stale'],
      ['Cursor', 'found'],
      ['Claude Desktop', 'missing'],
    ]
  );
  assert.equal(allInstalled(rows), false);
  assert.equal(allInstalled(rows.filter((r) => r.state === 'installed' || r.state === 'missing')), true);
  assert.equal(allInstalled(agentRows([row('cursor')])), false, 'nothing found is not installed');
});

test('the spotlight sits on the banner when the window covers it', () => {
  const banner = bannerOnScreen(1440);
  assert.deepEqual(banner, { x: 1080, y: 34, width: 344, height: 64 });
  const full = spotlight(banner, { x: 0, y: 0, width: 1440, height: 900 });
  assert.deepEqual(full, { x: 1252, y: 66, inside: true });
});

test('the spotlight takes the window corner nearest the banner when it is off the window', () => {
  const banner = bannerOnScreen(1440);
  const left = spotlight(banner, { x: 100, y: 200, width: 800, height: 600 });
  assert.deepEqual(left, { x: 752, y: 48, inside: false });
});

test('the agent prompt names the commands it can run', () => {
  const p = agentPrompt();
  assert.match(p, /dispatch-core project add/);
  assert.match(p, /dispatch-core task create/);
});

test('the welcome greets a new install only, and an upgrade with projects skips it', () => {
  assert.equal(welcomeOnLaunch(true, []), 'none');
  assert.equal(welcomeOnLaunch(true, [{ id: 'p-1' }]), 'none');
  assert.equal(welcomeOnLaunch(false, [{ id: 'p-1' }]), 'skip');
  assert.equal(welcomeOnLaunch(false, []), 'show');
  assert.equal(welcomeOnLaunch(false, null), 'show');
});
