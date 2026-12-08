// node --test web/src/ui/properties/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  byShortcut,
  dayName,
  dueQuickPicks,
  dueState,
  estimateName,
  estimateOptions,
  initials,
  labelsFromTasks,
  matches,
  monthGrid,
  parseDay,
  peopleFromTasks,
  priorityOptions,
  statusOptions,
  toggle,
} from './model.ts';

// A Tuesday.
const today = new Date(2026, 11, 8);

test('status options follow board order and number 1…', () => {
  const o = statusOptions(['done', 'todo', 'backlog', 'custom']);
  assert.deepEqual(o.map((x) => x.value), ['backlog', 'todo', 'done', 'custom']);
  assert.deepEqual(o.map((x) => x.shortcut), ['1', '2', '3', '4']);
  assert.equal(o[3].label, 'Custom');
  assert.equal(statusOptions().length, 6);
});

test('priority options are No priority 0 … Low 4', () => {
  const o = priorityOptions();
  assert.equal(o[0].label, 'No priority');
  assert.equal(byShortcut(o, '1').value, 'urgent');
  assert.equal(byShortcut(o, '4').value, 'low');
});

test('people come from tasks, the viewer first', () => {
  const tasks = [
    { fields: { assignee: 'human:zed' } },
    { fields: { assignee: 'agent:claude', creator: 'human:ada' } },
    { fields: { assignee: 'none' } },
  ];
  const o = peopleFromTasks(tasks, ['human:bo'], 'human:zed');
  assert.deepEqual(o.map((x) => x.value), ['human:zed', 'human:ada', 'human:bo', 'agent:claude']);
  assert.equal(o[3].group, 'Agents');
  assert.equal(initials('ada lovelace'), 'AL');
  assert.equal(initials('wyat'), 'W');
});

test('labels come from tasks, most used first', () => {
  const o = labelsFromTasks([{ fields: { labels: ['ui', 'bug'] } }, { fields: { labels: ['bug'] } }], () => 'red');
  assert.deepEqual(o.map((x) => x.value), ['bug', 'ui']);
  assert.equal(o[0].color, 'red');
  assert.deepEqual(toggle(['a', 'b'], 'a'), ['b']);
  assert.deepEqual(toggle(['a'], 'b'), ['a', 'b']);
});

test('estimates', () => {
  assert.deepEqual(estimateOptions('exponential').map((x) => x.value), ['', '1', '2', '4', '8', '16']);
  assert.equal(estimateName(1), '1 point');
  assert.equal(estimateName(3, 'tshirt'), 'M');
  assert.equal(estimateName(null), 'No estimate');
});

test('typed dates', () => {
  assert.equal(parseDay('today', today), '2026-12-08');
  assert.equal(parseDay('tomorrow', today), '2026-12-09');
  assert.equal(parseDay('fri', today), '2026-12-11');
  assert.equal(parseDay('tue', today), '2026-12-15');
  assert.equal(parseDay('next monday', today), '2026-12-14');
  assert.equal(parseDay('3d', today), '2026-12-11');
  assert.equal(parseDay('in 2 weeks', today), '2026-12-22');
  assert.equal(parseDay('dec 20', today), '2026-12-20');
  assert.equal(parseDay('20 dec', today), '2026-12-20');
  assert.equal(parseDay('jan 3', today), '2027-01-03');
  assert.equal(parseDay('nov 1', today), '2027-11-01');
  assert.equal(parseDay('12/31', today), '2026-12-31');
  assert.equal(parseDay('2027-02-01', today), '2027-02-01');
  assert.equal(parseDay('feb 30', today), null);
  assert.equal(parseDay('banana', today), null);
});

test('date names and states', () => {
  assert.equal(dayName('2026-12-08', today), 'Today');
  assert.equal(dayName('2026-12-09', today), 'Tomorrow');
  assert.equal(dayName('2026-12-11', today), 'Fri');
  assert.equal(dayName('2026-12-25', today), 'Dec 25');
  assert.equal(dayName('2027-01-25', today), 'Jan 25, 2027');
  assert.equal(dayName(null, today), 'No date');
  assert.equal(dueState('2026-12-07', today), 'overdue');
  assert.equal(dueState('2026-12-10', today), 'soon');
  assert.equal(dueState('2026-12-20', today), 'later');
  const picks = dueQuickPicks(today);
  assert.equal(picks.find((p) => p.label === 'End of this week').day, '2026-12-11');
});

test('month grid starts on Monday and covers the month', () => {
  const g = monthGrid(2026, 11);
  assert.equal(g[0][0].getDay(), 1);
  assert.equal(g[0][0].getDate(), 30); // Mon Nov 30
  const days = g.flat().filter((d) => d.getMonth() === 11);
  assert.equal(days.length, 31);
});

test('search matches words and keywords', () => {
  const o = { value: 'in-progress', label: 'In progress', keywords: ['started'] };
  assert.ok(matches(o, 'prog'));
  assert.ok(matches(o, 'in pro'));
  assert.ok(matches(o, 'start'));
  assert.ok(!matches(o, 'done'));
});
