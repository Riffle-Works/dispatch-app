// node --test web/src/lib/ids.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { codeRanges, idParts, lookupOf, nameIds, short, targetOf } from './ids.ts';

const lookup = lookupOf({
  tasks: [
    { id: 't-30046c1c', project: 'p-939854', key: 'APP-3', fields: { title: 'Attach images and files to the Overseer chat' } },
    { id: 't-b6fdd082', project: 'p-939854', key: 'APP-4', fields: { title: 'Fix login' } },
  ],
  runs: [
    { id: 'r-8438f9f9', project: 'p-939854', task: 't-30046c1c' },
    { id: 'r-f421b595', project: 'p-939854', task: 't-b6fdd082' },
  ],
  projects: [{ id: 'p-939854', name: 'dispatch-app' }],
  sessions: [
    { id: 'claude-code-214a7d', client: 'claude-code', cwd: '/x/probe2', purpose: 'Port the graph' },
    { id: 'claude-code-608b3c', client: 'claude-code', cwd: '/x/Sites', task: 't-b6fdd082' },
  ],
});

test('ids become their names, and a run says its task once', () => {
  assert.equal(
    nameIds('Four runs in p-939854 are each waiting: r-8438f9f9 (t-30046c1c), r-f421b595 (t-b6fdd082).', lookup),
    'Four runs in dispatch-app are each waiting: APP-3 · Attach images and files to the…, APP-4 · Fix login.'
  );
});

test("a session's bare hex names it too", () => {
  assert.equal(
    nameIds('Six sessions have gone quiet: 214a7d, 608b3c and claude-code-214a7d.', lookup),
    'Six sessions have gone quiet: Port the graph, APP-4 · Fix login and Port the graph.'
  );
});

test('unknown ids and words stay as written', () => {
  const s = 'r-00000000 (t-30046c1c) and deadbeef stay; so does the word (maybe).';
  assert.equal(nameIds(s, lookup), 'r-00000000 (APP-3 · Attach images and files to the…) and deadbeef stay; so does the word (maybe).');
  assert.equal(nameIds('a-b c', new Map()), 'a-b c');
});

test('ids in code spans, code blocks and link targets stay as written', () => {
  const md = 'Run `dispatch run r-8438f9f9` for r-8438f9f9.\n\n```\nr-f421b595\n```\n\n[see](https://x/r-f421b595) p-939854';
  const out = nameIds(md, lookup);
  assert.ok(out.includes('`dispatch run r-8438f9f9`'));
  assert.ok(out.includes('```\nr-f421b595\n```'));
  assert.ok(out.includes('(https://x/r-f421b595)'));
  assert.ok(out.endsWith('dispatch-app'));
  assert.ok(out.includes('for APP-3'));
});

test('an unclosed fence protects to the end', () => {
  const md = 'p-939854\n~~~\np-939854';
  assert.deepEqual(codeRanges(md), [[9, md.length]]);
  assert.equal(nameIds(md, lookup), 'dispatch-app\n~~~\np-939854');
});

test('linked ids keep the id in the title', () => {
  const login = (id) => ({ text: 'APP-4 · Fix login', href: `dispatch:run/${id}`, title: id });
  assert.deepEqual(idParts('Blocked: r-f421b595.', lookup), ['Blocked: ', login('r-f421b595'), '.']);
  assert.deepEqual(idParts('r-f421b595 (t-b6fdd082)', lookup), [login('r-f421b595')]);
  assert.deepEqual(idParts('run (r-f421b595)', lookup), ['run (', login('r-f421b595'), ')']);
  assert.deepEqual(idParts('no ids', lookup), ['no ids']);
  const odd = lookupOf({ tasks: [{ id: 't-1', project: 'p', key: 'A-1', fields: { title: 'Use [x] *now*' } }], runs: [], projects: [], sessions: [] });
  assert.deepEqual(idParts('t-1', odd), [{ text: 'A-1 · Use [x] *now*', href: 'dispatch:task/p/t-1', title: 't-1' }]);
});

test('a link says where it goes', () => {
  assert.deepEqual(targetOf('dispatch:task/p-1/t-1'), { kind: 'task', project: 'p-1', id: 't-1' });
  assert.deepEqual(targetOf('dispatch:run/r-1'), { kind: 'run', id: 'r-1' });
  assert.equal(targetOf('https://example.com'), null);
});

test('a long title is cut with an ellipsis', () => {
  assert.equal(short('abc', 5), 'abc');
  assert.equal(short('abcdefgh', 5), 'abcd…');
});
