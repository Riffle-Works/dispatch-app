// node --test web/src/lib/security.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bySeverity, highCount, issuesLabel, lineAt, openCount, taskFindings } from './security.ts';

const f = (severity, file = 'a.rs', line = 1) => ({ severity, title: 't', file, line, why: 'w', fix: 'x' });
const pass = (findings, status = 'done') => ({ status, findings, head: 'h', round: 0, effort: 'high', atMs: 1 });

test('findings read worst first, keeping their order within a severity', () => {
  const got = bySeverity([f('low', 'l'), f('high', 'h1'), f('critical', 'c'), f('odd', 'o'), f('high', 'h2'), f('medium', 'm')]);
  assert.deepEqual(
    got.map((x) => x.file),
    ['c', 'h1', 'h2', 'm', 'l', 'o']
  );
});

test('only a finished pass counts its high and critical findings', () => {
  assert.equal(highCount(pass([f('critical'), f('high'), f('medium'), f('low')])), 2);
  assert.equal(highCount(pass([f('high')], 'running')), 0);
  assert.equal(highCount(pass([f('high')], 'failed')), 0);
  assert.equal(highCount(null), 0);
  assert.equal(highCount(undefined), 0);
});

test('the count is said in words', () => {
  assert.equal(issuesLabel(1), '1 security issue');
  assert.equal(issuesLabel(3), '3 security issues');
});

test('findings stay open while the run can still change', () => {
  const run = (state, sec) => ({ id: 'r', project: 'p', task: 't', state, updatedAtMs: 1, security: sec });
  assert.equal(openCount(run('ready', pass([f('low'), f('high')]))), 2);
  assert.equal(openCount(run('fixing', pass([f('low')]))), 1);
  assert.equal(openCount(run('landed', pass([f('high')]))), 0);
  assert.equal(openCount(run('closed', pass([f('high')]))), 0);
  assert.equal(openCount(run('ready', pass([f('high')], 'running'))), 0);
  assert.equal(openCount(run('ready', null)), 0);
  assert.equal(openCount(run('ready', undefined)), 0);
});

test("a task's badge follows its newest run alone", () => {
  const runs = [
    { id: 'r1', project: 'p', task: 'a', state: 'ready', updatedAtMs: 5, security: pass([f('high'), f('low')]) },
    { id: 'r2', project: 'p', task: 'b', state: 'ready', updatedAtMs: 5, security: pass([f('high')]) },
    { id: 'r3', project: 'p', task: 'b', state: 'working', updatedAtMs: 9, security: null },
    { id: 'r4', project: 'q', task: 'a', state: 'landed', updatedAtMs: 5, security: pass([f('high')]) },
  ];
  const got = taskFindings(runs);
  assert.deepEqual([...got], [['p/a', { run: 'r1', count: 2, high: 1 }]]);
});

test('a line of the new file is found in its hunk', () => {
  const hunks = [
    {
      header: '@@ -1,3 +1,4 @@',
      lines: [
        { kind: 'context', text: 'a' },
        { kind: 'add', text: 'b' },
        { kind: 'remove', text: 'old' },
        { kind: 'context', text: 'c' },
      ],
    },
    { header: '@@ -20,2 +21,2 @@ fn x', lines: [{ kind: 'remove', text: 'y' }, { kind: 'add', text: 'z' }, { kind: 'context', text: 'w' }] },
  ];
  assert.deepEqual(lineAt(hunks, 1), { hunk: 0, line: 0 });
  assert.deepEqual(lineAt(hunks, 2), { hunk: 0, line: 1 });
  assert.deepEqual(lineAt(hunks, 3), { hunk: 0, line: 3 });
  assert.deepEqual(lineAt(hunks, 21), { hunk: 1, line: 1 });
  assert.deepEqual(lineAt(hunks, 22), { hunk: 1, line: 2 });
  assert.equal(lineAt(hunks, 10), null);
  assert.equal(lineAt([{ header: 'garbage', lines: [{ kind: 'add', text: 'q' }] }], 1), null);
});
