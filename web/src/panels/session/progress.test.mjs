// node --test web/src/panels/session/progress.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { present } from './panes.ts';
import { checksSay, doneCount, pullEvery, pullSays } from './progress.ts';

const checks = (...s) => s.map((state) => ({ state }));

test('a failed check is said before running ones, and running before passed', () => {
  assert.deepEqual(checksSay(checks('passed', 'running', 'failed')), { state: 'failed', text: "1 check didn't pass" });
  assert.deepEqual(checksSay(checks('passed', 'running', 'running')), { state: 'running', text: '2 checks running' });
  assert.deepEqual(checksSay(checks('passed', 'other', 'passed')), { state: 'passed', text: '2 checks passed' });
  assert.deepEqual(checksSay([]), { state: 'other', text: 'No checks' });
});

test('a pull request says what is in its way', () => {
  const open = { state: 'open', draft: false, conflicts: false };
  assert.equal(pullSays(open), null);
  assert.equal(pullSays({ ...open, conflicts: true, draft: true }), 'Conflicts');
  assert.equal(pullSays({ ...open, draft: true }), 'Draft');
  assert.equal(pullSays({ ...open, state: 'merged', conflicts: true }), 'Merged');
  assert.equal(pullSays({ ...open, review: 'changes_requested' }), 'Changes requested');
  assert.equal(pullSays({ ...open, review: 'review_required' }), 'Needs review');
});

test('a pull request is read often only while its checks run', () => {
  assert.ok(pullEvery({ state: 'open', checks: checks('running') }) < 60_000);
  assert.ok(pullEvery({ state: 'open', checks: checks('passed') }) > 60_000);
  assert.ok(pullEvery({ state: 'merged', checks: checks('running') }) > 60_000);
  assert.ok(pullEvery(null) > 60_000);
});

test('steps done are counted', () => {
  assert.equal(doneCount([{ state: 'done' }, { state: 'active' }, { state: 'done' }]), 2);
});

test("an agent's pane never covers the one in front", () => {
  assert.deepEqual(present({ open: [], active: null }, 'browser'), { open: ['browser'], active: 'browser' });
  const d = present({ open: ['terminal'], active: 'terminal' }, 'browser');
  assert.deepEqual(d, { open: ['terminal', 'browser'], active: 'terminal' });
  assert.equal(present(d, 'browser'), d);
});
