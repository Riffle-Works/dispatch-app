// node --test web/src/panels/overseer/brief.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { briefAlert, clockWords, settled, severalProjects, timesWith, unlisted } from './brief.ts';

test('a row fades once what it named waits no more; a merge never waited', () => {
  const waiting = new Set(['r-1']);
  assert.equal(settled({ item: 'r-1' }, waiting), false);
  assert.equal(settled({ item: 'r-2' }, waiting), true);
  assert.equal(settled({}, waiting), false);
  assert.equal(settled({ item: null }, waiting), false);
});

test('what a section leaves out is counted', () => {
  assert.equal(unlisted({ total: 9, entries: [1, 2, 3, 4, 5] }), 4);
  assert.equal(unlisted({ total: 1, entries: [1] }), 0);
});

test('projects are named when there are several', () => {
  const b = (...projects) => ({ sections: projects.map((project) => ({ entries: [{ project }] })) });
  assert.equal(severalProjects(b('a', 'a')), false);
  assert.equal(severalProjects(b('a', 'b')), true);
});

test('times read as a clock, and a time of your own stays on the list', () => {
  // The space before AM is the platform's choice.
  assert.match(clockWords('08:00', 'en-US'), /^8:00\sAM$/);
  const times = timesWith('07:00');
  assert.equal(times[0], '05:00');
  assert.equal(times.at(-1), '12:00');
  assert.equal(times.length, 15);
  assert.deepEqual(timesWith('06:45').slice(3, 6), ['06:30', '06:45', '07:00']);
});

test('only a brief that just came is news', () => {
  const line = { role: 'brief', atMs: 1_000, refs: { brief: { headline: '2 PRs need you.' } } };
  assert.deepEqual(briefAlert(line, 2_000), { title: 'Morning brief', body: '2 PRs need you.' });
  const asked = { ...line, refs: { brief: { headline: 'x', byHand: true } } };
  assert.equal(briefAlert(asked, 2_000).title, 'Brief');
  assert.equal(briefAlert(line, 1_000 + 11 * 60_000), null);
  assert.equal(briefAlert({ ...line, role: 'report' }, 2_000), null);
  assert.equal(briefAlert({ role: 'brief', atMs: 1_000 }, 2_000), null);
  assert.equal(briefAlert(undefined, 0), null);
});
