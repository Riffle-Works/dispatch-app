// node --test web/src/views/issue/activity.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  FOLD_MS,
  diffList,
  emojiOf,
  foldHistory,
  insertMention,
  linkMentions,
  mentionAt,
  mergeActivity,
  phrase,
  same,
} from './activity.ts';

const set = (seq, atMs, field, old, now, actor = 'human:wyat') => ({
  seq,
  atMs,
  actor,
  task: 't-1',
  what: 'set',
  field,
  old,
  new: now,
});
const created = (seq, atMs) => ({ seq, atMs, actor: 'human:wyat', task: 't-1', what: 'created', new: { title: 'A' } });
const comment = (id, createdMs, author = 'human:ada', extra = {}) => ({
  id,
  task: 't-1',
  body: `comment ${id}`,
  author,
  createdMs,
  updatedMs: createdMs,
  ...extra,
});

test('same: arrays as sets, empties equal', () => {
  assert.equal(same(['a', 'b'], ['b', 'a']), true);
  assert.equal(same(null, []), true);
  assert.equal(same(undefined, ''), true);
  assert.equal(same(['a'], ['a', 'b']), false);
  assert.equal(same('todo', 'done'), false);
});

test('foldHistory drops quiet fields and no-op changes', () => {
  const out = foldHistory([
    created(1, 1000),
    set(2, 2000, 'updated', 'x', 'y'),
    set(3, 3000, 'labels', ['a'], ['a']),
    set(4, 4000, 'status', 'todo', 'started'),
  ]);
  assert.deepEqual(
    out.map((i) => i.key),
    ['e1-created', 'e4-status']
  );
});

test('foldHistory folds one person editing one field in a burst', () => {
  const out = foldHistory([
    set(1, 0, 'title', 'A', 'Ab'),
    set(2, 60_000, 'title', 'Ab', 'Abc'),
    set(3, 120_000, 'title', 'Abc', 'Abcd'),
  ]);
  assert.equal(out.length, 1);
  assert.equal(out[0].change.old, 'A');
  assert.equal(out[0].change.new, 'Abcd');
  assert.equal(out[0].atMs, 120_000);
});

test('foldHistory keeps edits apart across people, fields and time', () => {
  const out = foldHistory([
    set(1, 0, 'status', 'todo', 'started'),
    set(2, 1000, 'status', 'started', 'review', 'human:ada'),
    set(3, 2000, 'priority', 'none', 'high'),
    set(4, 2000 + FOLD_MS + 1, 'priority', 'high', 'urgent'),
  ]);
  assert.equal(out.length, 4);
});

test('foldHistory drops a fold that ends where it began', () => {
  const out = foldHistory([set(1, 0, 'status', 'todo', 'started'), set(2, 1000, 'status', 'started', 'todo')]);
  assert.equal(out.length, 0);
});

test('foldHistory keeps legacy comment records', () => {
  const out = foldHistory([
    {
      seq: 5,
      atMs: 5,
      actor: 'agent:claude',
      task: 't-1',
      what: 'record',
      record: { seq: 1, kind: 'comment', entry: { text: 'hello' }, actor: 'agent:claude', atMs: 5 },
    },
  ]);
  assert.equal(out[0].type, 'record');
  assert.equal(out[0].text, 'hello');
  assert.equal(out[0].kind, 'comment');
});

test('foldHistory sorts by seq whatever the input order', () => {
  const out = foldHistory([set(3, 30, 'status', 'a', 'b'), created(1, 10)]);
  assert.deepEqual(
    out.map((i) => i.seq),
    [1, 3]
  );
});

test('mergeActivity interleaves history and threads by time', () => {
  const items = mergeActivity(
    [created(1, 100), set(2, 300, 'status', 'todo', 'started')],
    [{ root: comment('c1', 200), replies: [] }, { root: comment('c2', 400), replies: [] }]
  );
  assert.deepEqual(
    items.map((i) => i.key),
    ['e1-created', 'cc1', 'e2-status', 'cc2']
  );
});

test('mergeActivity puts a history line before a comment at the same time', () => {
  const items = mergeActivity([set(2, 500, 'status', 'todo', 'started')], [{ root: comment('c1', 500), replies: [] }]);
  assert.deepEqual(
    items.map((i) => i.type),
    ['event', 'thread']
  );
});

test('mergeActivity orders replies oldest first', () => {
  const [t] = mergeActivity([], [{ root: comment('c1', 1), replies: [comment('r2', 30), comment('r1', 20)] }]);
  assert.deepEqual(
    t.thread.replies.map((r) => r.id),
    ['r1', 'r2']
  );
});

test('phrase words common changes', () => {
  const names = { status: (s) => s.toUpperCase(), person: (a) => a.replace('human:', '') };
  assert.deepEqual(phrase(set(1, 0, 'status', 'todo', 'done'), names), { verb: 'changed status', from: 'TODO', to: 'DONE' });
  assert.deepEqual(phrase(set(1, 0, 'assignee', null, 'human:ada'), names), { verb: 'assigned', to: 'ada' });
  assert.equal(phrase(set(1, 0, 'assignee', 'human:ada', null), names).verb, 'unassigned');
  assert.equal(phrase(set(1, 0, 'labels', ['a'], ['b', 'c'])).verb, 'added label b, c and removed label a');
  assert.equal(phrase(set(1, 0, 'body', '', 'x')).verb, 'added a description');
  assert.equal(phrase(set(1, 0, 'body', 'x', 'y')).verb, 'updated the description');
  assert.equal(phrase(set(1, 0, 'blockedBy', [], ['t-2'])).verb, 'marked as blocked by t-2');
  assert.equal(phrase(set(1, 0, 'links', [], [{ url: 'https://x', title: 'Spec' }])).verb, 'added link Spec');
  assert.equal(phrase(created(1, 0)).verb, 'created the issue');
  assert.deepEqual(phrase(set(1, 0, 'weird', null, 3)), { verb: 'set weird to', to: '3' });
});

test('diffList compares attachments by name', () => {
  const d = diffList([{ name: 'a.png', title: 'A' }], [{ name: 'a.png', title: 'A2' }, { name: 'b.png' }]);
  assert.equal(d.added.length, 1);
  assert.equal(d.removed.length, 0);
});

test('mentionAt finds the @word at the caret', () => {
  assert.deepEqual(mentionAt('hi @wy', 6), { start: 3, query: 'wy' });
  assert.deepEqual(mentionAt('@', 1), { start: 0, query: '' });
  assert.equal(mentionAt('mail a@b', 8), null);
  assert.equal(mentionAt('hi @wy there', 12), null);
});

test('insertMention replaces the query and moves the caret', () => {
  assert.deepEqual(insertMention('hi @wy', 3, 6, 'wyat'), { text: 'hi @wyat ', caret: 9 });
  assert.deepEqual(insertMention('@a and', 0, 2, 'ada'), { text: '@ada and', caret: 5 });
});

test('linkMentions links handles outside code only', () => {
  assert.equal(linkMentions('ping @ada.'), 'ping [@ada](mention:ada).');
  assert.equal(linkMentions('`@ada` and @grace'), '`@ada` and [@grace](mention:grace)');
  assert.equal(linkMentions('a@b.com'), 'a@b.com');
  assert.equal(linkMentions('```\n@x\n```'), '```\n@x\n```');
});

test('phrase treats the core\'s "none" as unset', () => {
  assert.equal(phrase(set(1, 0, 'assignee', 'human:ada', 'none')).verb, 'unassigned');
  assert.equal(phrase(set(1, 0, 'assignee', 'none', 'human:ada')).verb, 'assigned');
});

test('emojiOf maps short codes and keeps emoji', () => {
  assert.equal(emojiOf(':+1:'), '👍');
  assert.equal(emojiOf('🚀'), '🚀');
  assert.equal(emojiOf('constructor'), 'constructor');
  assert.equal(emojiOf('__proto__'), '__proto__');
});
