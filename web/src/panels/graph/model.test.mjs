// node --test web/src/panels/graph/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { chartContext, reshapesWhole, stateOf } from './model.ts';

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
