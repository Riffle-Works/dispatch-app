// node --test web/src/views/issues/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DEFAULT_DISPLAY,
  STEP,
  dropChanges,
  laneKeys,
  moveChange,
  moveInResult,
  nest,
  normalizeDisplay,
  queryParams,
  liveRuns,
  sameLive,
  progressSections,
  reorder,
  sameList,
  sameProgress,
  sameRowProps,
  sections,
  withRuns,
} from './model.ts';

const t = (id, fields = {}, project = 'p') => ({ id, project, key: `DIS-${id.slice(2)}`, fields: { title: id, ...fields } });
const ids = (rows) => rows.map((r) => `${'  '.repeat(r.depth)}${r.task.id}`);

// ---------------------------------------------------------------- display

test('normalizeDisplay keeps good values and repairs bad ones', () => {
  assert.deepEqual(normalizeDisplay(undefined), DEFAULT_DISPLAY);
  const d = normalizeDisplay({ layout: 'board', group: 'assignee', subGroup: 'assignee', order: 'created', properties: ['labels', 'nope', 'id'] });
  assert.equal(d.layout, 'board');
  assert.equal(d.group, 'assignee');
  assert.equal(d.subGroup, 'none', 'a sub-group equal to the group is dropped');
  assert.equal(d.dir, 'desc', 'created defaults to newest first');
  assert.deepEqual(d.properties, ['id', 'labels'], 'unknown properties dropped, canonical order');
  assert.equal(normalizeDisplay({ group: 'zzz' }).group, 'progress', 'Running, To do, Done by default');
  assert.equal(normalizeDisplay({ group: 'status', subGroup: 'progress' }).subGroup, 'none', 'progress never sub-groups');
});

test('queryParams asks the core to group, sub-group and sort', () => {
  const q = queryParams({ ...DEFAULT_DISPLAY, group: 'priority', subGroup: 'assignee', order: 'manual', dir: 'asc', emptyGroups: true }, 'p-1');
  assert.equal(q.project, 'p-1');
  assert.equal(q.group, 'priority');
  assert.equal(q.subGroup, 'assignee');
  assert.deepEqual(q.sort, [{ field: 'manual', dir: 'asc' }]);
  assert.equal(q.emptyGroups, true);
  assert.equal(queryParams(DEFAULT_DISPLAY).everywhere, true, 'no project: every project');
  const none = queryParams({ ...DEFAULT_DISPLAY, group: 'none', subGroup: 'labels' });
  assert.equal(none.group, null);
  assert.equal(none.subGroup, null, 'no sub-group without a group');
  assert.equal(queryParams({ ...DEFAULT_DISPLAY, layout: 'board', group: 'none' }).group, 'status', 'the board always has columns');
});

// ---------------------------------------------------------------- nesting

const family = [
  t('t-1'),
  t('t-2', { parent: 't-1' }),
  t('t-3'),
  t('t-4', { parent: 't-2' }),
  t('t-5', { parent: 't-9' }), // parent not in this group
];

test('nested puts sub-issues under their parent, in the core order', () => {
  const rows = nest(family, [0, 1, 2, 3, 4], 'nested');
  assert.deepEqual(ids(rows), ['t-1', '  t-2', '    t-4', 't-3', 't-5']);
  assert.equal(rows[0].children, 1);
  assert.equal(rows[1].children, 1);
  assert.equal(rows[3].children, 0);
});

test('a child listed before its parent still nests under it', () => {
  assert.deepEqual(ids(nest(family, [3, 1, 0], 'nested')), ['t-1', '  t-2', '    t-4']);
});

test('folding a parent hides its descendants', () => {
  const rows = nest(family, [0, 1, 2, 3], 'nested', new Set(['p/t-1']));
  assert.deepEqual(ids(rows), ['t-1', 't-3']);
  assert.equal(rows[0].collapsed, true);
  assert.equal(rows[0].children, 1);
});

test('hidden leaves sub-issues out; flat lists them as they come', () => {
  assert.deepEqual(ids(nest(family, [0, 1, 2, 3, 4], 'hidden')), ['t-1', 't-3']);
  assert.deepEqual(ids(nest(family, [3, 0], 'flat')), ['t-4', 't-1']);
});

test('parents are matched within the same project only', () => {
  const tasks = [t('t-1', {}, 'a'), t('t-2', { parent: 't-1' }, 'b')];
  assert.deepEqual(ids(nest(tasks, [0, 1], 'nested')), ['t-1', 't-2']);
});

test('a loop of parents does not hang or drop rows', () => {
  const tasks = [t('t-1', { parent: 't-2' }), t('t-2', { parent: 't-1' })];
  const rows = nest(tasks, [0, 1], 'nested');
  assert.equal(rows.length, 2);
});

// ---------------------------------------------------------------- sections

const answer = {
  tasks: [t('t-1', { status: 'todo' }), t('t-2', { status: 'done' }), t('t-3', { status: 'todo', parent: 't-1' })],
  total: 3,
  groups: [
    { key: 'todo', count: 2, rows: [0, 2], subGroups: [{ key: 'human:wyat', count: 1, rows: [0] }, { key: null, count: 1, rows: [2] }] },
    { key: 'done', count: 1, rows: [1], subGroups: [{ key: 'agent:x', count: 1, rows: [1] }] },
    { key: 'canceled', count: 0, rows: [] },
  ],
};

test('sections follow the core groups, with nested rows and sub-groups', () => {
  const s = sections(answer, { subIssues: 'nested' });
  assert.deepEqual(s.map((x) => x.key), ['todo', 'done', 'canceled']);
  assert.deepEqual(ids(s[0].rows), ['t-1', '  t-3']);
  assert.deepEqual(s[0].order, [0, 2]);
  assert.deepEqual(s[0].subs.map((x) => x.key), ['human:wyat', null]);
  assert.deepEqual(laneKeys(s), ['human:wyat', 'agent:x', null]);
});

test('with no groups, one section holds every task in order', () => {
  const s = sections({ tasks: answer.tasks, total: 3, groups: [] }, { subIssues: 'flat' });
  assert.equal(s.length, 1);
  assert.equal(s[0].key, null);
  assert.deepEqual(ids(s[0].rows), ['t-1', 't-2', 't-3']);
});

// ---------------------------------------------------------------- moving

test('moveChange writes the grouped field', () => {
  const task = t('t-1', { labels: ['bug', 'ui'] });
  assert.deepEqual(moveChange('status', 'todo', 'done', task), { status: 'done' });
  assert.equal(moveChange('status', 'todo', 'todo', task), null);
  assert.deepEqual(moveChange('priority', 'high', null, task), { priority: 'none' });
  assert.deepEqual(moveChange('assignee', 'human:a', null, task), { assignee: null });
  assert.deepEqual(moveChange('labels', 'bug', 'perf', task), { fields: { labels: ['ui', 'perf'] } });
  assert.deepEqual(moveChange('labels', null, 'bug', t('t-2')), { fields: { labels: ['bug'] } });
  assert.deepEqual(moveChange('milestone', null, 't-7', task), { fields: { milestone: 't-7' } });
  assert.equal(moveChange('parent', null, 't-1', task), null, 'not its own parent');
  assert.equal(moveChange('project', 'a', 'b', task), null, 'a drag does not move projects');
});

test('reorder puts one task between its neighbours when there is room', () => {
  const list = [
    { id: 'a', sortOrder: 1024 },
    { id: 'b', sortOrder: 2048 },
    { id: 'c', sortOrder: 3072 },
  ];
  assert.deepEqual(reorder(list, 'c', 1), [{ id: 'c', sortOrder: 1536 }]);
  assert.deepEqual(reorder(list, 'c', 0), [{ id: 'c', sortOrder: 1024 - STEP }]);
  assert.deepEqual(reorder(list, 'a', 99), [{ id: 'a', sortOrder: 3072 + STEP }]);
  assert.deepEqual(reorder([{ id: 'a' }], 'a', 0), [{ id: 'a', sortOrder: 0 }]);
});

test('reorder numbers the list afresh when a neighbour has no place', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c', sortOrder: 3 * STEP }];
  assert.deepEqual(reorder(list, 'c', 1), [
    { id: 'a', sortOrder: STEP },
    { id: 'c', sortOrder: 2 * STEP },
    { id: 'b', sortOrder: 3 * STEP },
  ]);
});

test('reorder numbers afresh when the gap is used up', () => {
  const list = [{ id: 'a', sortOrder: 1 }, { id: 'b', sortOrder: 1 }, { id: 'c', sortOrder: 5 }];
  const out = reorder(list, 'c', 1);
  assert.ok(out.length > 1);
  const order = Object.fromEntries(out.map((p) => [p.id, p.sortOrder]));
  assert.ok(order.a < order.c && order.c < order.b);
});

test('dropChanges sets the new group and, in manual order, the place', () => {
  const res = {
    tasks: [t('t-1', { status: 'todo', sortOrder: 1024 }), t('t-2', { status: 'done', sortOrder: 1024 }), t('t-3', { status: 'done', sortOrder: 2048 })],
    total: 3,
    groups: [
      { key: 'todo', count: 1, rows: [0] },
      { key: 'done', count: 2, rows: [1, 2] },
    ],
  };
  const target = sections(res, { subIssues: 'flat' })[1];
  const drop = { index: 0, from: { group: 'todo' }, to: { group: 'done', at: 1 } };
  const out = dropChanges(res, target, drop, { group: 'status', lane: 'none' }, true);
  assert.deepEqual(out, [{ task: res.tasks[0], change: { status: 'done', fields: { sortOrder: 1536 } } }]);
  // Not manual: only the group changes.
  assert.deepEqual(dropChanges(res, target, drop, { group: 'status', lane: 'none' }, false), [
    { task: res.tasks[0], change: { status: 'done' } },
  ]);
  // Within its group, `at` counts the task in place: t-2 after t-3.
  const same = { index: 1, from: { group: 'done' }, to: { group: 'done', at: 2 } };
  assert.deepEqual(dropChanges(res, target, same, { group: 'status', lane: 'none' }, true), [
    { task: res.tasks[1], change: { fields: { sortOrder: 2048 + STEP } } },
  ]);
});

test('dropChanges writes the swimlane field too', () => {
  const res = { tasks: [t('t-1', { status: 'todo', priority: 'low' })], total: 1, groups: [{ key: 'todo', count: 1, rows: [0] }] };
  const target = sections(res, { subIssues: 'flat' })[0];
  const drop = { index: 0, from: { group: 'todo', lane: 'low' }, to: { group: 'done', lane: 'urgent', at: 0 } };
  assert.deepEqual(dropChanges(res, target, drop, { group: 'status', lane: 'priority' }, false)[0].change, {
    status: 'done',
    priority: 'urgent',
    fields: undefined,
  });
});

test('moveInResult moves the row between groups and fixes the counts', () => {
  const next = moveInResult(answer, { index: 0, from: { group: 'todo' }, to: { group: 'done', at: 0 } });
  assert.deepEqual(next.groups.map((g) => [g.key, g.count, g.rows]), [
    ['todo', 1, [2]],
    ['done', 2, [0, 1]],
    ['canceled', 0, []],
  ]);
  assert.equal(answer.groups[0].rows.length, 2, 'the old answer is untouched');
});

test('moveInResult reorders within a group, counting the task in place', () => {
  const res = { tasks: [t('t-1'), t('t-2'), t('t-3')], total: 3, groups: [{ key: 'x', count: 3, rows: [0, 1, 2] }] };
  const next = moveInResult(res, { index: 0, from: { group: 'x' }, to: { group: 'x', at: 2 } });
  assert.deepEqual(next.groups[0].rows, [1, 0, 2]);
  assert.equal(next.groups[0].count, 3);
});

test('moveInResult moves between lanes and makes a missing lane', () => {
  const next = moveInResult(answer, { index: 1, from: { group: 'done', lane: 'agent:x' }, to: { group: 'todo', lane: 'agent:x', at: 0 } });
  const todo = next.groups[0];
  assert.deepEqual(todo.rows, [1, 0, 2]);
  assert.deepEqual(todo.subGroups.map((s) => [s.key, s.rows]), [
    ['human:wyat', [0]],
    [null, [2]],
    ['agent:x', [1]],
  ]);
  assert.deepEqual(next.groups[1].subGroups.map((s) => [s.key, s.count]), [['agent:x', 0]]);
});

test('moveInResult on an ungrouped answer keeps the order as one group', () => {
  const res = { tasks: [t('t-1'), t('t-2')], total: 2, groups: [] };
  const next = moveInResult(res, { index: 1, from: { group: null }, to: { group: null, at: 0 } });
  assert.deepEqual(ids(sections(next, { subIssues: 'flat' })[0].rows), ['t-2', 't-1']);
});

test('childProgress counts sub-issues and the done ones', async () => {
  const { childProgress } = await import('./model.ts');
  const tasks = [t('t-1'), t('t-2', { parent: 't-1', status: 'done' }), t('t-3', { parent: 't-1', status: 'todo' }), t('t-4', { parent: 't-1', statusType: 'completed', status: 'shipped' })];
  assert.deepEqual(childProgress(tasks).get('p/t-1'), { total: 3, done: 2 });
  assert.equal(childProgress(tasks).get('p/t-2'), undefined);
});

test('the core\'s "none" assignee is the No assignee group, last', () => {
  const res = {
    tasks: [t('t-1', { assignee: 'none' }), t('t-2', { assignee: 'human:a' })],
    total: 2,
    groups: [{ key: 'none', count: 1, rows: [0] }, { key: 'human:a', count: 1, rows: [1] }],
  };
  const s = sections(res, { subIssues: 'flat', group: 'assignee' });
  assert.deepEqual(s.map((x) => x.key), ['human:a', null]);
  const pr = sections({ ...res, groups: [{ key: 'none', count: 1, rows: [0] }] }, { subIssues: 'flat', group: 'priority' });
  assert.equal(pr[0].key, 'none', 'priority none is a real value');
  const moved = moveInResult(res, { index: 1, from: { group: 'human:a' }, to: { group: null, at: 0 } });
  assert.deepEqual(moved.groups.map((g) => [g.key, g.rows]), [['none', [1, 0]], ['human:a', []]]);
});

test('sameProgress and sameList compare by contents', () => {
  const p = (entries) => new Map(entries);
  assert.ok(sameProgress(p([['a', { total: 2, done: 1 }]]), p([['a', { total: 2, done: 1 }]])));
  assert.ok(!sameProgress(p([['a', { total: 2, done: 1 }]]), p([['a', { total: 2, done: 2 }]])));
  assert.ok(!sameProgress(p([['a', { total: 2, done: 1 }]]), p([['b', { total: 2, done: 1 }]])));
  assert.ok(!sameProgress(p([]), p([['a', { total: 1, done: 0 }]])));
  assert.ok(sameList(['todo', 'done'], ['todo', 'done']));
  assert.ok(!sameList(['todo', 'done'], ['done', 'todo']));
  assert.ok(!sameList(['todo'], ['todo', 'done']));
});

test('a row compares by its task, place and section order, not identity', () => {
  const task = () => ({ project: 'p', id: 't-1', fields: { title: 'A', labels: ['x'] } });
  const props = (t, order = [0, 1]) => ({
    row: { task: t, index: 0, depth: 0, children: 0, collapsed: false },
    place: { section: { key: 'todo', count: 2, order, rows: [], subs: [] }, group: 'todo' },
  });
  assert.ok(sameRowProps(props(task()), props(task())));
  assert.ok(!sameRowProps(props(task()), props({ ...task(), fields: { title: 'B', labels: ['x'] } })));
  assert.ok(!sameRowProps(props(task()), props(task(), [1, 0])));
  const withFindings = (count) => {
    const p = props(task());
    p.row.findings = count ? { run: 'r', count, high: 0 } : null;
    return p;
  };
  assert.ok(sameRowProps(withFindings(0), props(task())));
  assert.ok(!sameRowProps(withFindings(0), withFindings(2)), 'a row redraws when its findings change');
  assert.ok(!sameRowProps(withFindings(1), withFindings(2)));
  const withRun = (held) => {
    const p = props(task());
    p.row.run = { id: 'r', since: 1, held };
    return p;
  };
  assert.ok(sameRowProps(withRun(false), withRun(undefined)));
  assert.ok(!sameRowProps(withRun(true), withRun(false)), 'a row redraws when its run starts after waiting');
});

test('a run held until the Mac has room is live, marked held, and its change is seen', () => {
  const run = (pending) => ({ id: 'r-1', project: 'p', task: 't-1', state: 'starting', pending, createdAtMs: 1, updatedAtMs: 2 });
  const held = liveRuns([run({ do: 'launch' })]);
  assert.equal(held.get('p/t-1').held, true);
  const started = liveRuns([run(null)]);
  assert.equal(started.get('p/t-1').held, false);
  assert.ok(!sameLive(held, started), 'held and started differ');
  assert.ok(sameLive(held, liveRuns([run({ do: 'launch' })])));
});

// ---------------------------------------------------------------- progress

test('progress groups by live runs, then by finished statuses, in the core\'s order', () => {
  const tasks = [t('t-1'), t('t-2', { status: 'done' }), t('t-3', { status: 'started' }), t('t-4', { status: 'canceled' }), t('t-5')];
  const live = liveRuns([
    { id: 'r-1', project: 'p', task: 't-3', state: 'working', createdAtMs: 100, updatedAtMs: 200 },
    { id: 'r-0', project: 'p', task: 't-5', state: 'landed', createdAtMs: 1, updatedAtMs: 2 },
  ]);
  assert.deepEqual([...live.keys()], ['p/t-3'], 'only live runs count');
  const list = progressSections({ tasks, total: 5, groups: [] }, live, { subIssues: 'flat' });
  assert.deepEqual(
    list.map((s) => [s.key, s.rows.map((r) => r.task.id)]),
    [
      ['running', ['t-3']],
      ['todo', ['t-1', 't-5']],
      ['done', ['t-2', 't-4']],
    ]
  );
  const shown = withRuns(list, live);
  assert.deepEqual(shown[0].rows[0].run, { id: 'r-1', since: 100, held: false, at: 200 });
  assert.equal(shown[1].rows[0].run, null);
  const flagged = withRuns(list, live, new Map([['p/t-1', { run: 'r-9', count: 2, high: 1 }]]));
  assert.deepEqual(flagged[1].rows[0].findings, { run: 'r-9', count: 2, high: 1 }, 'open findings ride on the row');
  assert.equal(flagged[1].rows[1].findings, null);
  assert.equal(shown[1].rows[0].findings, null, 'none without a findings map');
  assert.deepEqual(
    progressSections({ tasks: [t('t-1')], total: 1, groups: [] }, new Map(), { subIssues: 'flat' }).map((s) => s.key),
    ['todo'],
    'empty groups are left out'
  );
});

test('queryParams asks ungrouped for progress', () => {
  const q = queryParams({ ...DEFAULT_DISPLAY, group: 'progress', subGroup: 'assignee' });
  assert.equal(q.group, null);
  assert.equal(q.subGroup, null);
});

test('Running holds every task with a live run, named by id or key, whatever its status', () => {
  const tasks = [t('t-1', { status: 'todo' }), t('t-2', { status: 'done' }), t('t-3', { status: 'backlog' }), t('t-4'), t('t-5')];
  const live = liveRuns([
    { id: 'r-1', project: 'p', task: 'DIS-1', state: 'working', createdAtMs: 1, updatedAtMs: 2 },
    { id: 'r-2', project: 'p', task: 't-2', state: 'checking', createdAtMs: 1, updatedAtMs: 2 },
    { id: 'r-3', project: 'p', task: 'DIS-3', state: 'checks-failed', waitingOn: ['human:w'], createdAtMs: 1, updatedAtMs: 2 },
    { id: 'r-4', project: 'p', task: 't-4', state: 'starting', pending: { do: 'launch' }, createdAtMs: 1, updatedAtMs: 2 },
    { id: 'r-5', project: 'p', task: 'DIS-5', state: 'checks-failed', waitingOn: [], createdAtMs: 1, updatedAtMs: 2 },
    { id: 'r-6', project: 'q', task: 'DIS-5', state: 'working', createdAtMs: 1, updatedAtMs: 2 },
  ]);
  const list = withRuns(progressSections({ tasks, total: 5, groups: [] }, live, { subIssues: 'flat' }), live);
  assert.deepEqual(
    list.map((s) => [s.key, s.count, s.rows.map((r) => r.task.id)]),
    [
      ['running', 4, ['t-1', 't-2', 't-3', 't-4']],
      ['todo', 1, ['t-5']],
    ],
    'waiting on its person and held count; ended runs and other projects do not'
  );
  assert.equal(list[0].rows[0].run.id, 'r-1', 'a run named by key rides on its row');
  assert.equal(list[0].rows[3].run.held, true);
});

test('Needs you comes first, out of every other group, and never folds a sub-task away', () => {
  const tasks = [
    t('t-1', { status: 'todo' }),
    t('t-2', { status: 'done' }),
    t('t-3', { status: 'started' }),
    t('t-4', { parent: 't-3' }),
    t('t-5', { status: 'started' }),
  ];
  const live = liveRuns(
    ['t-3', 't-4', 't-5'].map((task) => ({ id: `r-${task}`, project: 'p', task, state: 'working', createdAtMs: 1, updatedAtMs: 2 }))
  );
  const need = (kind) => ({ kind, run: 'r', label: kind, detail: null, atMs: 1, more: 0 });
  // t-1 is named by its key, as a run started by key names it.
  const needs = new Map([
    ['p/DIS-1', need('review')],
    ['p/t-3', need('gate')],
    ['p/t-4', need('question')],
  ]);
  const of = (subIssues) =>
    withRuns(progressSections({ tasks, total: 5, groups: [] }, live, { subIssues }, new Set(['p/t-3']), needs), live, undefined, needs);
  const list = of('nested');
  assert.deepEqual(
    list.map((s) => [s.key, s.rows.map((r) => r.task.id)]),
    [
      ['needs', ['t-1', 't-3', 't-4']],
      ['running', ['t-5']],
      ['done', ['t-2']],
    ]
  );
  assert.equal(list[0].rows[0].need.kind, 'review');
  assert.equal(list[1].rows[0].need, null);
  assert.deepEqual(
    of('hidden')[0].rows.map((r) => r.task.id),
    ['t-1', 't-3', 't-4'],
    'a display without sub-tasks still shows one that waits'
  );
});

test('a row redraws when what it waits for changes, and rides in any grouping', () => {
  const task = t('t-1');
  const need = { kind: 'gate', run: 'r', label: 'Approval', detail: 'ls', atMs: 1, more: 0 };
  const row = (n, theirs) =>
    withRuns([{ key: 'todo', count: 1, order: [0], rows: [{ task, index: 0, depth: 0, children: 0, collapsed: false }], subs: [] }],
      new Map(), undefined, n ? new Map([['p/t-1', n]]) : undefined, theirs ? new Map([['t-1', theirs]]) : undefined)[0];
  const props = (s) => ({ row: s.rows[0], place: { section: s, group: 'todo' } });
  assert.deepEqual(row(need).rows[0].need, need);
  assert.ok(sameRowProps(props(row(need)), props(row({ ...need }))));
  assert.ok(!sameRowProps(props(row(need)), props(row({ ...need, detail: 'pwd' }))));
  assert.ok(!sameRowProps(props(row(need)), props(row(null))));
  assert.equal(row(null, 'maya').rows[0].theirs, 'maya');
  assert.ok(!sameRowProps(props(row(null, 'maya')), props(row(null))));
});
