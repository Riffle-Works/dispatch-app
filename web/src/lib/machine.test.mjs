// node --test web/src/lib/machine.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { busyNote, heldForMachine } from './machine.ts';

test('a calm Mac shows nothing', () => {
  assert.equal(busyNote(null), null);
  assert.equal(busyNote({ busy: false, why: null, waiting: 0 }), null);
  assert.equal(busyNote({ busy: false, why: 'stale', waiting: 3 }), null, 'only busy counts');
});

test('a busy Mac says how many wait, and why in one line', () => {
  assert.deepEqual(busyNote({ busy: true, why: 'memory pressure is critical', waiting: 2 }), {
    label: 'Mac busy · 2 waiting',
    why: 'Memory pressure is critical. New runs start once it calms.',
  });
  assert.equal(busyNote({ busy: true, why: 'x', waiting: 0 }).label, 'Mac busy', 'no count when none wait');
  assert.equal(busyNote({ busy: true, waiting: 1 }, 'box').label, 'box busy · 1 waiting', 'a server says its name');
  assert.equal(busyNote({ busy: true, waiting: 1 }).why, 'It is short on room. New runs start once it calms.');
});

test('only a run not yet started, next to launch, is held', () => {
  assert.ok(heldForMachine({ state: 'starting', pending: { do: 'launch' } }));
  assert.ok(!heldForMachine({ state: 'starting', pending: null }));
  assert.ok(!heldForMachine({ state: 'starting' }));
  assert.ok(!heldForMachine({ state: 'checking', pending: { do: 'check' } }));
  assert.ok(!heldForMachine({ state: 'working', pending: { do: 'launch' } }), 'a started run is not held');
});
