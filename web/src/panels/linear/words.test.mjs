// node --test web/src/panels/linear/words.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { advice, cameIn, countLine, fromCore, isMissingMethod, leftThere, percent, phaseLine } from './words.ts';

test('a count reads "120 of 480", or the count alone while the total is unknown', () => {
  assert.equal(countLine(120, 480), '120 of 480');
  assert.equal(countLine(1200, 4800), '1,200 of 4,800');
  assert.equal(countLine(500, 480), '480 of 480', 'never past the total');
  assert.equal(countLine(37, null), '37');
});

test('a bar fills by the count, and only moves when the total is unknown', () => {
  assert.equal(percent(120, 480), 25);
  assert.equal(percent(0, 0), 100);
  assert.equal(percent(3, null), null);
});

test('the phase is the core’s words, or a plain default', () => {
  assert.equal(phaseLine({ phase: 'Reading issues' }), 'Reading issues…');
  assert.equal(phaseLine({ phase: 'Linking sub-issues…' }), 'Linking sub-issues…');
  assert.equal(phaseLine(null), 'Bringing your Linear issues in…');
  assert.equal(phaseLine({ phase: '  ' }), 'Bringing your Linear issues in…');
});

test('done says what came in', () => {
  assert.equal(cameIn(480, 3), '480 issues from 3 projects came in.');
  assert.equal(cameIn(1, 1), '1 issue from 1 project came in.');
  assert.equal(cameIn(12, 0), '12 issues came in.');
  assert.equal(cameIn(0, 0, 480), 'Nothing new. All 480 issues were already here.');
  assert.equal(cameIn(0, 0), 'Nothing came in. This Linear team has no open issues.');
});

test('initiatives count as something that came in', () => {
  assert.equal(cameIn(0, 0, 480, 2), '2 initiatives came in. All 480 issues were already here.');
  assert.equal(cameIn(12, 3, 0, 1), '12 issues and 1 initiative came in.');
  assert.equal(cameIn(0, 0, 0, 1), '1 initiative came in.');
});

test('initiatives left in Linear are named, a few at most', () => {
  assert.equal(leftThere([]), null);
  assert.equal(leftThere(['Growth']), '1 initiative stayed in Linear, since only other teams work on it: Growth.');
  assert.equal(
    leftThere(['A', 'B', 'C', 'D', 'E']),
    '5 initiatives stayed in Linear, since only other teams work on them: A, B, C and 2 more.'
  );
});

test('each error says what to do, with the button that does it', () => {
  assert.equal(advice('Linear refused the token (401 Unauthorized)').action, 'signIn');
  assert.equal(advice('not signed in to Linear').action, 'signIn');
  assert.equal(advice('rate limited by Linear').action, 'retry');
  assert.match(advice('Rate limit exceeded').say, /Wait a minute/);
  assert.equal(advice('project p-1 has no linear connection').action, 'settings');
  assert.match(advice('request timed out').say, /Check your connection/);
  const other = advice('the board refused the write.');
  assert.equal(other.say, 'The import stopped: the board refused the write. Import again to finish. Nothing comes in twice.');
  assert.equal(other.action, 'retry');
});

test('a method this core lacks is told apart from other failures', () => {
  assert.equal(isMissingMethod('the core has no method `linear.importStatus`'), true);
  assert.equal(isMissingMethod('{"code":-32601,"message":"Method not found"}'), true);
  assert.equal(isMissingMethod('rate limited'), false);
});

test('the core’s progress event reads as a status, and a bare one never crashes the page', () => {
  // `linear.import.progress` as dispatch-core sends it.
  const s = fromCore({
    project: 'p-1', phase: 'reading', done: 120, total: 480, errors: [], errorCount: 0,
    paused: null, cancelling: false, startedAtMs: 1, updatedAtMs: 2, finishedAtMs: null,
  });
  assert.deepEqual(s.projects, []);
  assert.deepEqual(s.issues, { done: 120, total: 480 });
  assert.equal(phaseLine(s), 'Reading Linear…');
  assert.equal(s.running, true);
  const failed = fromCore({ phase: 'failed', done: 3, total: null, errors: ['Linear rate limit'] });
  assert.equal(failed.running, false);
  assert.equal(failed.error, 'Linear rate limit');
  for (const bare of [null, undefined, {}, { phase: 7 }]) {
    const b = fromCore(bare);
    assert.equal(b.projects.length, 0);
    assert.deepEqual(b.issues, { done: 0, total: null });
  }
  const already = { running: true, phase: 'x', projects: [{ id: 'a', name: 'A', done: 1, total: 2 }], issues: { done: 1, total: 2 } };
  assert.equal(fromCore(already), already, 'a status already in this shape passes through');
});
