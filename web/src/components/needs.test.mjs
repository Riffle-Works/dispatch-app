// node --test web/src/components/needs.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { needsOf, needsYou, sameNeeds, waitsOnThem } from './needs.ts';

const item = (kind, task, more = {}) => ({
  item: `${kind}-${task}`,
  kind,
  project: 'p',
  task,
  run: `r-${task}`,
  atMs: 10,
  choices: ['approve', 'deny'],
  ...more,
});
const run = (task, state, more = {}) => ({ id: `r-${task}`, state, ...more });

test('a task says what it waits for: the kind, then what is asked', () => {
  const needs = needsYou(
    [
      item('question', 't-1', { choices: ['reply'], asked: { text: 'Which date format should exports use?' } }),
      item('gate', 't-2', { asked: { tool: 'Bash', text: 'pnpm db:migrate' } }),
      item('gate', 't-3', { asked: { tool: 'Edit', text: 'src/auth/token.ts' } }),
      item('checks-failed', 't-4', { choices: ['send-back', 'dismiss'] }),
      item('review', 't-5', { choices: ['merge', 'dismiss'] }),
      item('pr', 't-6', { choices: ['merge', 'dismiss'] }),
      item('pr', 't-7', { choices: ['merge', 'dismiss'] }),
      item('failed', 't-8', { choices: ['retry', 'dismiss'] }),
    ],
    [
      run('t-1', 'waiting'),
      run('t-2', 'working'),
      run('t-4', 'checks-failed', { checks: [{ name: 'lint', ok: true }, { name: 'unit tests', ok: false }] }),
      run('t-5', 'ready'),
      run('t-6', 'pr-open', { pr: { number: 7, ci: 'success' } }),
      run('t-7', 'pr-open', { pr: { number: 8, ci: 'failure' } }),
      run('t-8', 'failed', { reason: 'the agent could not reach the queue' }),
    ]
  );
  assert.deepEqual(
    [...needs].map(([k, n]) => [k, n.label, n.detail]),
    [
      ['p/t-1', 'Question', 'Which date format should exports use?'],
      ['p/t-2', 'Approval', 'pnpm db:migrate'],
      ['p/t-3', 'Approval', 'Edit token.ts?'],
      ['p/t-4', 'Checks failed', 'unit tests'],
      ['p/t-5', 'Ready to land', null],
      ['p/t-6', 'Pull request', 'to review'],
      ['p/t-7', 'Pull request', 'CI failed'],
      ['p/t-8', 'Failed', 'the agent could not reach the queue'],
    ]
  );
});

test('news that can only be dismissed, and items with no task, mark nothing', () => {
  const needs = needsYou(
    [
      item('landed', 't-1', { choices: ['dismiss'] }),
      item('pr-feedback', 't-2', { choices: ['dismiss'] }),
      item('gate', null),
      item('connection', null, { project: null }),
    ],
    []
  );
  assert.equal(needs.size, 0);
});

test('a finished run sent back to its agent waits on nobody, but its question still does', () => {
  const pr = item('pr', 't-1', { choices: ['merge', 'dismiss'] });
  assert.equal(needsYou([pr], [run('t-1', 'fixing')]).size, 0);
  assert.equal(needsYou([pr], [run('t-1', 'pr-open')]).size, 1);
  const asks = needsYou([pr, item('gate', 't-1', { asked: { tool: 'Bash', text: 'ls' } })], [run('t-1', 'fixing')]);
  assert.equal(asks.get('p/t-1').kind, 'gate');
  assert.equal(asks.get('p/t-1').more, 0);
});

test('several things about one task show the most pressing, longest waiting first, and count the rest', () => {
  const items = [
    item('review', 't-1', { choices: ['merge', 'dismiss'], atMs: 1 }),
    item('question', 't-1', { item: 'late', atMs: 30, choices: ['reply'], asked: { text: 'Later?' } }),
    item('question', 't-1', { item: 'early', atMs: 20, choices: ['reply'], asked: { text: 'Earlier?' } }),
  ];
  const n = needsYou(items, []).get('p/t-1');
  assert.deepEqual([n.detail, n.more, n.atMs], ['Earlier?', 2, 20]);
  assert.deepEqual(
    needsOf(items, [], { project: 'p', id: 't-1' }).map((i) => i.item),
    ['early', 'late', 'review-t-1'],
    'its page lists them in that order'
  );
});

test("a task's page finds its items by id or key, in its own project only", () => {
  const items = [item('gate', 'DIS-1'), item('failed', 't-1'), item('gate', 'DIS-1', { project: 'q' }), item('gate', null)];
  const found = needsOf(items, [], { project: 'p', id: 't-1', key: 'DIS-1' });
  assert.deepEqual(
    found.map((i) => [i.project, i.task]),
    [
      ['p', 'DIS-1'],
      ['p', 't-1'],
    ]
  );
  assert.deepEqual(needsOf(items, [], { project: 'p', id: 't-9', key: null }), [], 'no key matches no item without a task');
});

test('sameNeeds compares by contents', () => {
  const of = (text) => needsYou([item('question', 't-1', { choices: ['reply'], asked: { text } })], []);
  assert.ok(sameNeeds(of('Which one?'), of('Which one?')));
  assert.ok(!sameNeeds(of('Which one?'), of('Which two?')));
  assert.ok(!sameNeeds(of('Which one?'), new Map()));
});

test('a teammate whose agent is blocked is named; a working one is not', () => {
  const them = waitsOnThem([
    { task: 't-1', state: 'blocked', who: 'maya' },
    { task: 't-2', state: 'working', who: 'maya' },
    { task: 't-3', state: 'blocked', who: null },
    { task: null, state: 'blocked', who: 'sam' },
  ]);
  assert.deepEqual([...them], [
    ['t-1', 'maya'],
    ['t-3', 'a teammate'],
  ]);
});
