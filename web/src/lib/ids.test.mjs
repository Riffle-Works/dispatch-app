// node --test web/src/lib/ids.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { codeRanges, idParts, lookupOf, nameIds, sharedLookup, short, splitter, targetOf, textWith } from './ids.ts';
import { remarkTextLinks } from './text-links.ts';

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

// The lists as the store holds them: each message brings fresh objects.
const fresh = (x) => JSON.parse(JSON.stringify(x));
const lists = {
  tasks: [
    { id: 't-1', project: 'p-1', key: 'APP-1', fields: { title: 'Fix login' } },
    { id: 't-2', project: 'p-1', key: 'APP-2', fields: { title: 'Fix search' } },
  ],
  runs: [{ id: 'r-1', project: 'p-1', task: 't-1', turns: 1 }],
  projects: [{ id: 'p-1', name: 'web' }],
  sessions: [{ id: 'claude-code-214a7d', client: 'claude-code', purpose: 'Port the graph' }],
};

test('one lookup serves every text until the lists change', () => {
  const get = sharedLookup();
  const a = get(lists);
  assert.deepEqual(a, lookupOf(lists));
  assert.equal(get({ ...lists }), a);
});

test('a change that names nothing anew keeps the same lookup', () => {
  const get = sharedLookup();
  const a = get(lists);
  const runs = fresh(lists.runs);
  runs[0].turns++;
  assert.equal(get({ ...lists, runs }), a);
  assert.equal(get(fresh(lists)), a);
});

test('a rename, an addition, a removal and a move each make a new lookup', () => {
  const change = (f) => {
    const get = sharedLookup();
    const a = get(lists);
    const next = fresh(lists);
    f(next);
    const b = get(next);
    assert.notEqual(b, a);
    assert.deepEqual(b, lookupOf(next));
  };
  change((l) => (l.tasks[0].fields.title = 'Fix sign-in'));
  change((l) => l.tasks.push({ id: 't-3', project: 'p-1', key: 'APP-3', fields: {} }));
  change((l) => l.tasks.pop());
  change((l) => (l.tasks[1].id = 't-9'));
  change((l) => (l.tasks[1].project = 'p-2'));
  change((l) => (l.sessions[0].purpose = 'Port the board'));
  // Same label either way, but `r-1 (t-1)` now reads differently.
  change((l) => {
    l.tasks[1] = { ...l.tasks[0], id: 't-2' };
    l.runs[0].task = 't-2';
  });
});

test('a text follows the items it mentions, and only those', () => {
  const get = sharedLookup();
  const named = textWith('See r-1 and t-3.', nameIds);
  assert.equal(named(get(lists)), 'See APP-1 · Fix login and t-3.');

  const [login, search] = lists.tasks;
  const late = (title) => ({ id: 't-3', project: 'p-1', key: 'APP-3', fields: { title } });
  const read = (...tasks) => named(get({ ...lists, tasks }));
  assert.equal(read(login, { ...search, fields: { title: 'Elsewhere' } }), 'See APP-1 · Fix login and t-3.');
  // A task arrives after the text that mentions it, is renamed, then goes.
  assert.equal(read(login, search, late('Late')), 'See APP-1 · Fix login and APP-3 · Late.');
  assert.equal(read(login, search, late('Later')), 'See APP-1 · Fix login and APP-3 · Later.');
  assert.equal(read(login, search), 'See APP-1 · Fix login and t-3.');
});

test('a text is swapped once per lookup', () => {
  let n = 0;
  const get = sharedLookup();
  const text = textWith('t-1', (t, l) => (n++, nameIds(t, l)));
  for (let i = 0; i < 3; i++) text(get(fresh(lists)));
  assert.equal(n, 1);
});

test('a key two projects share is told apart by the words after it, across marks', () => {
  const two = lookupOf({
    tasks: [
      { id: 't-1', project: 'p-1', key: 'DIS-7', fields: { title: 'Fix login' } },
      { id: 't-2', project: 'p-2', key: 'DIS-7', fields: { title: 'Add search' } },
    ],
    runs: [],
    projects: [],
    sessions: [],
  });
  const text = (value) => ({ type: 'text', value });
  const drawn = (...rest) => {
    const tree = { type: 'paragraph', children: [{ type: 'strong', children: [text('DIS-7')] }, ...rest] };
    remarkTextLinks((t, after) => idParts(t, two, after))(tree);
    return tree.children[0].children[0];
  };
  assert.equal(drawn(text(' · Fix login')).url, 'dispatch:task/p-1/t-1');
  assert.equal(drawn(text(' '), { type: 'emphasis', children: [text('Add search')] }).url, 'dispatch:task/p-2/t-2');
  assert.deepEqual(drawn(text(' is done')), text('DIS-7'));
});

test('a message keeps its split until what its own ids say changes', () => {
  const get = sharedLookup();
  const read = splitter('See t-1.');
  const first = read(get(lists));
  const [login, search] = lists.tasks;
  assert.equal(read(get({ ...lists, tasks: [login, { ...search, fields: { title: 'Elsewhere' } }] })), first);
  const renamed = read(get({ ...lists, tasks: [{ ...login, fields: { title: 'Sign in' } }, search] }));
  assert.notEqual(renamed, first);
  assert.equal(renamed('t-1', () => '')[0].text, 'APP-1 · Sign in');
});
