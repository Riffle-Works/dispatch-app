// node --test web/src/shell/run-alerts.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { newRuns, NO_RUNS_SEEN, runAlert, runNews } from './run-alerts.ts';

const it = (kind, run, atMs = 1) => ({ item: run, run, kind, atMs });
const keys = (r) => r.notify.map((n) => n.news.key);

test('a run that becomes ready or fails is news; what already waited is not', () => {
  let r = newRuns(NO_RUNS_SEEN, [it('review', 'r-1')]);
  assert.deepEqual(keys(r), []);
  r = newRuns(r.seen, [it('review', 'r-1'), it('failed', 'r-2'), it('checks-failed', 'r-3')]);
  assert.deepEqual(keys(r), ['failed:r-2', 'failed:r-3']);
  r = newRuns(r.seen, [it('review', 'r-1'), it('failed', 'r-2'), it('checks-failed', 'r-3')]);
  assert.deepEqual(keys(r), []);
});

test('asks, landings and the rest are not this news', () => {
  for (const k of ['gate', 'question', 'usage-limit', 'connection', 'landed', 'closed', 'security', 'constructor'])
    assert.equal(runNews(it(k, 'r-1')), null, k);
});

test('ready, then its pull request opens: said once', () => {
  let r = newRuns({ ...NO_RUNS_SEEN, ready: true }, [it('review', 'r-1', 5)]);
  assert.deepEqual(keys(r), ['ready:r-1']);
  r = newRuns(r.seen, [it('pr', 'r-1', 9)]);
  assert.deepEqual(keys(r), []);
});

test('sent back and ready again is news again; a read that missed it is not', () => {
  let r = newRuns({ ...NO_RUNS_SEEN, ready: true }, [it('review', 'r-1', 5)]);
  r = newRuns(r.seen, []);
  r = newRuns(r.seen, [it('review', 'r-1', 5)]);
  assert.deepEqual(keys(r), []);
  r = newRuns(newRuns(r.seen, []).seen, [it('review', 'r-1', 8)]);
  assert.deepEqual(keys(r), ['ready:r-1']);
});

test('one run is named, several are counted', () => {
  const said = (kind, run, name) => ({ news: runNews(it(kind, run)), name, project: 'Atlas' });
  assert.equal(runAlert([]), null);
  assert.deepEqual(runAlert([said('failed', 'r-1', 'APP-3 Edit every field')]), {
    title: 'Run failed',
    body: 'APP-3 Edit every field\nAtlas',
  });
  assert.deepEqual(runAlert([said('review', 'r-1', 'a'), said('failed', 'r-2', 'b'), said('pr', 'r-3', 'c')]), {
    title: '3 runs finished',
    body: '2 ready · 1 failed',
  });
});
