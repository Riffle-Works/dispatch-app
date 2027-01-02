// node --test web/src/panels/threads/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { groupsOf, headline, threadsOf } from './model.ts';

const KNOWN = {
  projects: [
    { id: 'p-1', name: 'core', path: '/w/core' },
    { id: 'p-2', name: 'app', path: '/w/app' },
  ],
  sessions: [
    { id: 't1', address: 'agent:me/t1', state: 'working', cwd: '/w/core/x' },
    { id: 't2', address: 'agent:me/t2', state: 'ended', cwd: '/w/app' },
  ],
  runs: [
    { session: 't3', project: 'p-2', state: 'checks-failed' },
    { session: 't4', project: 'p-2', state: 'stopped' },
  ],
  tasks: [{ id: 't-0000aaaa', key: 'APP-7', project: 'p-2' }],
};
let at = 0;
const item = (thread, from, over = {}, state = 'notified', via = 'direct') => ({
  delivery: { state, via },
  message: { id: thread, thread, from, kind: 'question', body: '', createdAtMs: ++at, ...over },
});
const waits = (...items) => threadsOf(items, [], KNOWN).filter((t) => t.waiting).map((t) => t.id);

test('a question waits on you only while who asked is still there', () => {
  assert.deepEqual(waits(item('live', 'agent:me/t1')), ['live']);
  assert.deepEqual(waits(item('resumes', 'agent:me/t3')), ['resumes'], 'its run can go on');
  assert.deepEqual(waits(item('ended', 'agent:me/t2'), item('over', 'agent:me/t4'), item('gone', 'agent:me/t9')), []);
});

test('a person, and a teammate’s agent, are always there', () => {
  assert.deepEqual(waits(item('agent', 'agent:sam/t9', { who: 'Sam' }), item('person', 'human:sam')), ['person', 'agent']);
});

test('an answered question and a plain message wait on no one', () => {
  assert.deepEqual(waits(item('a', 'agent:me/t1', {}, 'answered'), item('b', 'agent:me/t1', { kind: 'message' })), []);
});

test('threads go by project: named, worked in, or by the task they name', () => {
  const items = [
    item('named', 'agent:me/t9', { data: { project: 'p-1' } }),
    item('object', 'agent:me/t9', { data: { project: { id: 'p-1' } } }),
    item('run', 'agent:me/t4'),
    item('folder', 'agent:me/t2'),
    item('task', 'agent:me/t9', { body: 'Done with APP-7.' }),
    item('unknown', 'agent:me/t9', { body: 'UTF-8 is fine', data: { project: 'p-9' } }),
    item('channel', 'agent:me/t9', {}, 'read', 'channel'),
    item('asks', 'agent:me/t1'),
  ];
  const groups = groupsOf(threadsOf(items, [item('lost', 'human:me')], KNOWN), KNOWN.projects);
  assert.deepEqual(
    groups.map((g) => [g.name, g.threads.map((t) => t.id)]),
    [
      ['Not delivered', ['lost']],
      ['Needs you', ['asks']],
      ['app', ['task', 'folder', 'run']],
      ['core', ['object', 'named']],
      ['Channels', ['channel']],
      ['Direct', ['unknown']],
    ]
  );
});

test('a row says what a message is about first', () => {
  assert.equal(headline('Task request rq-387daa66b5ee006f for project p-f2b8ce, for the Overseer: Docs picker'), 'Docs picker');
  assert.equal(headline('The agent asks to use Bash: git push'), 'Bash: git push');
  assert.equal(headline('The Overseer asks to start CORE-7.'), 'Start CORE-7.');
  assert.equal(headline('The agent asks to '), 'The agent asks to ');
  assert.equal(headline('Which one?'), 'Which one?');
});
