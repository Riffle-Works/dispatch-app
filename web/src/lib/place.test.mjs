// node --test web/src/lib/place.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { coreWords, hosts, leftToDo, machineOf, older, repoName, spots, sshHost } from './place.ts';

const box = {
  name: 'box',
  command: ['ssh', '-T', '-o', 'BatchMode=yes', '--', 'me@box', 'exec dispatch-core connect'],
  cloud: 'ssh',
  status: { state: 'up' },
};
const team = { name: 'dispatch', command: [], server: 'https://team.example', status: { state: 'up' } };

test('a server that cannot be reached is not a dead core', () => {
  const down = { state: 'down', machine: 'box', error: 'timed out' };
  assert.equal(machineOf(down), 'box');
  assert.deepEqual(coreWords(down), {
    label: 'Can’t reach box',
    about: 'Agents there keep running. Trying again: timed out',
  });
  assert.equal(coreWords({ state: 'down', error: 'x' }).label, 'Core down');
  assert.equal(coreWords({ state: 'connected', version: '1.0.36' }).label, 'Core 1.0.36');
  assert.equal(coreWords({ state: 'connected', version: '1.0.36', machine: 'box' }).label, 'On box');
  assert.equal(coreWords({ state: 'looking' }), null);
});

test('a team server never runs Dispatch', () => {
  assert.deepEqual(hosts([team, box]), [box]);
});

test('the host to update is the one it was set up on', () => {
  assert.equal(sshHost(box), 'me@box');
  assert.equal(sshHost({ ...box, cloud: 'railway' }), null);
  assert.equal(sshHost({ ...box, cloud: null }), null, 'one added by hand is the person’s to update');
});

test('projects are listed by home, and a team’s stay out', () => {
  const p = (name, home) => ({ id: name, name, path: `/x/${name}`, home });
  const list = spots(
    [p('web', null), p('api', { machine: 'box', project: 'api' }), p('shared', { machine: 'dispatch', project: 's' })],
    [box, team]
  );
  assert.deepEqual(
    list.map((s) => [s.project.name, s.at]),
    [
      ['api', 'machine'],
      ['web', 'here'],
    ]
  );
});

test('versions compare by number, and words never do', () => {
  assert.equal(older('1.0.9', '1.0.10'), true);
  assert.equal(older('1.0.10', '1.0.10'), false);
  assert.equal(older('1.1.0', '1.0.10'), false);
  assert.equal(older('dev', '1.0.10'), false);
});

test('setup’s notes leave out what the page’s own buttons do', () => {
  assert.deepEqual(leftToDo(['`box` has no codex.', 'Next: `dispatch-core run start <task> --on box`.']), ['box has no codex.']);
  assert.deepEqual(leftToDo(undefined), []);
});

test('a git address names its folder', () => {
  assert.equal(repoName('https://github.com/wsoule/dispatch-core.git'), 'dispatch-core');
  assert.equal(repoName('git@github.com:wsoule/site/'), 'site');
  assert.equal(repoName('ssh://git@host/x/y'), 'y');
  for (const bad of ['', 'dispatch', '/Users/me/code', '-u x', 'https://github.com', 'git@host:..', 'a b'])
    assert.equal(repoName(bad), null, bad);
});
