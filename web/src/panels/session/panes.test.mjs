// node --test web/src/panels/session/panes.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { close, closed, parse, toggle } from './panes.ts';

test('a toggle opens a pane in front, and a second one closes it', () => {
  const a = toggle(closed, 'terminal');
  assert.deepEqual(a, { open: ['terminal'], active: 'terminal' });
  const b = toggle(a, 'tasks');
  assert.deepEqual(b, { open: ['terminal', 'tasks'], active: 'tasks' });
  assert.deepEqual(toggle(b, 'terminal'), { open: ['terminal', 'tasks'], active: 'terminal' });
  assert.deepEqual(toggle(b, 'tasks'), { open: ['terminal'], active: 'terminal' });
});

test('closing the front pane brings its neighbour forward', () => {
  const d = { open: ['terminal', 'browser', 'tasks'], active: 'browser' };
  assert.deepEqual(close(d, 'browser'), { open: ['terminal', 'tasks'], active: 'tasks' });
  assert.deepEqual(close({ open: ['tasks'], active: 'tasks' }, 'tasks'), closed);
  assert.deepEqual(close(d, 'terminal'), { open: ['browser', 'tasks'], active: 'browser' });
});

test('a stored dock drops what it does not know', () => {
  assert.deepEqual(parse(null), closed);
  assert.deepEqual(parse('nonsense'), closed);
  assert.deepEqual(parse('{"open":["terminal","gone","terminal"],"active":"gone"}'), {
    open: ['terminal'],
    active: 'terminal',
  });
});
