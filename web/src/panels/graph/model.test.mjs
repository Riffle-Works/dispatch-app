// node --test web/src/panels/graph/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { reshapesWhole } from './model.ts';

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
