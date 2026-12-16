// node --test web/src/onboarding/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  agentRows,
  allInstalled,
  coachFor,
  COUNTED,
  countedSteps,
  diskProposal,
  bringPrompt,
  isGuarded,
  isStep,
  needed,
  nextStep,
  prevStep,
  restore,
  resumeAt,
  welcomeOnLaunch,
} from './model.ts';

test('steps run splash to bringing your work, last, and back stops at the welcome', () => {
  assert.equal(nextStep('splash'), 'welcome');
  assert.deepEqual(COUNTED, ['look', 'agents', 'permissions', 'phone', 'linear', 'bring']);
  assert.equal(nextStep('phone'), 'linear');
  assert.equal(nextStep('linear'), 'bring');
  assert.equal(nextStep('bring'), 'bring');
  assert.equal(prevStep('look'), 'welcome');
  assert.equal(prevStep('welcome'), 'welcome');
  // Join your team, only for someone with an invite link.
  assert.equal(nextStep('welcome'), 'look');
  assert.equal(nextStep('welcome', true), 'team');
  assert.equal(nextStep('team'), 'look');
  assert.equal(prevStep('look', true), 'team');
  assert.equal(prevStep('team', true), 'welcome');
  assert.deepEqual(countedSteps(false), COUNTED);
  assert.deepEqual(countedSteps(true), ['team', ...COUNTED]);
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

test('the coach points at the prompt until it was answered, then at System Settings', () => {
  for (const g of ['not_determined', 'unknown']) {
    const c = coachFor('notifications', g);
    assert.equal(c.target, 'banner');
    assert.deepEqual(c.clicks, ['Options', 'Allow']);
  }
  assert.equal(coachFor('notifications', 'denied').target, 'settings');
  const disk = coachFor('full-disk-access', 'denied');
  assert.equal(disk.target, 'settings');
  assert.match(disk.detail, /Quit & Reopen/, 'setup resumes after macOS reopens Dispatch');
  const other = coachFor('full-disk-access', 'denied', 'Terminal');
  assert.deepEqual(other.clicks, ['Terminal', 'Turn it on'], 'points at the app macOS checks');
});

test('Full Disk Access is needed only for a project in a guarded folder', () => {
  assert.ok(isGuarded('/Users/w/Documents/notes'));
  assert.ok(isGuarded('/Users/w/Library/Mobile Documents/com~apple~CloudDocs/x'));
  assert.ok(!isGuarded('/Users/w/Sites/app'));
  assert.ok(!isGuarded('/Users/w/DocumentsArchive/app'));
  assert.equal(needed('full-disk-access', 'denied', 0), false);
  assert.equal(needed('full-disk-access', 'denied', 1), true);
  assert.equal(needed('notifications', 'not_determined', 0), true);
  assert.equal(needed('notifications', 'granted', 0), false);
});

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;
const repo = (name, more = {}) => ({
  path: `/Users/w/Sites/${name}`,
  name,
  sources: ['folder'],
  activeMs: NOW - 40 * DAY,
  board: false,
  guarded: false,
  ...more,
});
const scan = {
  repos: [
    repo('active', { activeMs: NOW - 2 * DAY }),
    repo('old'),
    repo('claude', { sources: ['claude'] }),
    repo('board', { board: true }),
    repo('added', { activeMs: NOW }),
  ],
  claude: { found: true, model: 'opus', mcp: [{ name: 'posthog', scope: 'user' }], rules: 3 },
  codex: { found: false, model: null, mcp: [], rules: 0 },
  homes: [{ path: '/Users/w/.dispatch', projects: ['/Users/w/Sites/board'] }],
};
const added = ['/Users/w/Sites/added'];

test('the disk proposes recent, Claude Code and board repositories, never one already added', () => {
  const p = diskProposal(scan, added, NOW);
  assert.deepEqual(
    p.picks.map((x) => [x.name, x.checked]),
    [
      ['active', true],
      ['old', false],
      ['claude', true],
      ['board', true],
    ]
  );
  assert.equal(p.picks[0].why, 'Changed 2 days ago');
  assert.equal(p.picks[3].why, 'Has a Dispatch board to bring over');
});

test('the Overseer is told the added projects, to find their open work, and to ask first', () => {
  const picks = diskProposal(scan, added, NOW).picks.filter((p) => p.checked);
  const t = bringPrompt(scan, picks);
  assert.match(t, /^Setup: help me bring my existing work into Dispatch/);
  assert.match(t, /- active \(\/Users\/w\/Sites\/active\)/);
  assert.match(t, /- board \(\/Users\/w\/Sites\/board; its earlier Dispatch board was copied in\)/);
  assert.doesNotMatch(t, /Sites\/old/);
  assert.match(t, /posthog/);
  assert.match(t, /Create the ones I keep/);
  assert.match(t, /do not change the repositories/);
});

test('the welcome greets a new install only, and an upgrade with projects skips it', () => {
  assert.equal(welcomeOnLaunch(true, []), 'none');
  assert.equal(welcomeOnLaunch(true, [{ id: 'p-1' }]), 'none');
  assert.equal(welcomeOnLaunch(false, [{ id: 'p-1' }]), 'skip');
  assert.equal(welcomeOnLaunch(false, []), 'show');
  assert.equal(welcomeOnLaunch(false, null), 'show');
});

test('a launch resumes setup at the step saved, with the steps seen', () => {
  const at = resumeAt({ step: 'permissions', seen: ['look', 'agents', 'board'], made: { agents: true } });
  assert.deepEqual(at, {
    step: 'permissions',
    seen: ['look', 'agents', 'permissions'],
    made: { agents: true },
  });
  assert.deepEqual(resumeAt({ step: 'welcome' }), { step: 'welcome', seen: ['welcome'], made: {} });
});

test('nothing usable saved starts setup over', () => {
  for (const saved of [null, undefined, 'permissions', [], {}, { step: 'splash' }, { step: 'linear-v9' }]) {
    assert.equal(resumeAt(saved), null, JSON.stringify(saved));
  }
  assert.deepEqual(resumeAt({ step: 'phone', seen: 'look', made: [1] }), {
    step: 'phone',
    seen: ['phone'],
    made: {},
  });
});

test('what setup made comes back field by field, and only fields of the right kind', () => {
  const base = { agents: false, added: [], scan: null, scanNote: null };
  const back = restore(base, {
    agents: true,
    added: ['/Users/a/x'],
    scan: { repos: [] },
    scanNote: 'no git',
    stray: 1,
  });
  assert.deepEqual(back, { agents: true, added: ['/Users/a/x'], scan: { repos: [] }, scanNote: 'no git' });
  assert.deepEqual(restore(base, { agents: 'yes', added: 'x', scan: 3 }), base, 'wrong kinds are dropped');
});
