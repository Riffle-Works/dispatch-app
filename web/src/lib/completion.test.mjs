// node --test web/src/lib/completion.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { needsYou, whyOf } from '../components/needs.ts';
import { runNews } from '../shell/run-alerts.ts';
import { leftOf, notDoneLabel } from './completion.ts';

const hold = (kind) => ({ hold: { kind, why: `${kind}: its agent stopped` } });

test('a run that stopped before it was done does not read as failed checks', () => {
  assert.equal(notDoneLabel({ state: 'checks-failed', completion: hold('unfinished') }), 'Not finished');
  assert.equal(notDoneLabel({ state: 'checks-failed', completion: hold('unconfirmed') }), 'Not confirmed');
  assert.equal(notDoneLabel({ state: 'checks-failed', completion: {} }), null);
  assert.equal(notDoneLabel({ state: 'checks-failed' }), null, 'a run from before agents were asked');
});

test('a run between turns says it waits on a job, and one that ended does not', () => {
  const completion = { waiting: [{ id: 'j-1' }] };
  for (const state of ['working', 'fixing']) assert.equal(notDoneLabel({ state, completion }), 'Waiting on a job');
  assert.equal(notDoneLabel({ state: 'stopped', completion }), null);
});

test('what is left is said only while it is not done', () => {
  assert.equal(leftOf({ state: 'checks-failed', completion: { stated: { done: false, left: 'Run lint.' } } }), 'Run lint.');
  assert.equal(leftOf({ state: 'ready', completion: { stated: { done: true } } }), null);
  assert.equal(leftOf({ state: 'landed', completion: { stated: { done: false, left: 'Run lint.' } } }), null);
});

test('it waits on the person, with why, and is told once', () => {
  const it = { item: 'i', kind: 'unfinished', project: 'p', task: 't', run: 'r', atMs: 1, choices: ['send-back', 'dismiss'] };
  const run = { id: 'r', project: 'p', task: 't', state: 'checks-failed', reason: 'unfinished: its agent stopped' };
  assert.equal(needsYou([it], [run]).get('p/t').label, 'Not finished');
  assert.equal(whyOf(it, run), run.reason);
  assert.equal(needsYou([it], [{ ...run, state: 'fixing' }]).size, 0, 'its agent is at it again');
  assert.deepEqual(runNews(it), { key: 'failed:r', kind: 'failed', title: 'Run not finished' });
});
