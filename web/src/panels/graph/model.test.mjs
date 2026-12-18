// node --test web/src/panels/graph/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chartContext, openCards, reshapesWhole, stateOf } from './model.ts';

const changed = (fields) => ({ kind: 'task.changed', params: { project: 'p', id: 't-1', fields } });

test('only a change to names, kinds or homes reads the whole board again', () => {
  assert.ok(!reshapesWhole(changed({ status: 'done', assignee: 'human:me' })));
  assert.ok(!reshapesWhole({ kind: 'task.appended', params: {} }));
  assert.ok(reshapesWhole(changed({ title: 'Renamed' })));
  assert.ok(reshapesWhole(changed({ parent: 't-2' })));
  assert.ok(reshapesWhole(changed(undefined)));
  assert.ok(reshapesWhole({ kind: 'task.created', params: {} }));
  assert.ok(reshapesWhole({ kind: 'planning.changed', params: {} }));
});

test('a task a milestone dispatch holds reads queued; running and done win once they come', () => {
  const node = (over = {}) => ({ id: 't-1', kind: 'task', title: 'T', status: 'todo', state: 'unstarted', standing: 'waiting', ...over });
  const queued = new Set(['t-1']);
  const ctx = (runs = []) => chartContext('p', [], runs, [], queued);
  assert.equal(stateOf(node(), ctx()), 'queued');
  assert.equal(stateOf(node(), chartContext('p', [], [])), 'blocked');
  assert.equal(stateOf(node({ state: 'completed' }), ctx()), 'landed');
  // The core drops a task from the queue as its run starts; the run then reads working.
  const started = chartContext('p', [], [{ task: 't-1', project: 'p', state: 'working', startedAtMs: 1 }]);
  assert.equal(stateOf(node(), started), 'working');
});

test('Hide done leaves out finished cards and the waits that touch them', () => {
  const status = (health) => ({ asks: 0, failed: 0, working: 0, review: 0, done: 0, total: 1, health });
  const cards = {
    ids: ['m-1', 'm-2', 'm-3'],
    titleOf: new Map([['m-1', 'A'], ['m-2', 'B'], ['m-3', 'C']]),
    childrenOf: new Map(),
    edges: [
      { from: 'm-1', to: 'm-2', count: 1 },
      { from: 'm-2', to: 'm-3', count: 2 },
    ],
    pairs: new Map([
      ['m-1\u0000m-2', [['t-1', 't-2']]],
      ['m-2\u0000m-3', [['t-2', 't-3']]],
    ]),
    status: new Map([['m-1', status('finished')], ['m-2', status('moving')], ['m-3', status('idle')]]),
    mixes: new Map(),
  };
  const open = openCards(cards);
  assert.deepEqual(open.ids, ['m-2', 'm-3']);
  assert.deepEqual(open.edges, [{ from: 'm-2', to: 'm-3', count: 2 }]);
  assert.deepEqual([...open.pairs.keys()], ['m-2\u0000m-3']);
  const none = { ...cards, status: new Map([...cards.status].map(([k]) => [k, status('idle')])) };
  assert.equal(openCards(none), none, 'nothing finished: the same map');
});
