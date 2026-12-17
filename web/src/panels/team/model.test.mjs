// node --test web/src/panels/team/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  devicesInOrder,
  findInvite,
  hostChoices,
  hostOf,
  lacksLeave,
  machineFrom,
  machineName,
  serverToAdd,
  teamTitle,
  worksFor,
} from './model.ts';

const LINK = 'dispatch-join:tm-AbC123@https://app.dispatch.foo#c2VjcmV0LXNlY3JldA';

test('an invite link is found whole, pasted alone or inside a message', () => {
  assert.equal(findInvite(LINK), LINK);
  assert.equal(findInvite(`  ${LINK}\n`), LINK);
  assert.equal(findInvite(`Join us: ${LINK} (works once)`), LINK);
  assert.equal(findInvite('dispatch-join:tm-1@m-0a1b2c#abc'), 'dispatch-join:tm-1@m-0a1b2c#abc');
  for (const bad of ['', 'https://app.dispatch.foo', 'dispatch-join:tm-1@home', 'dispatch-join:tm-1#abc']) {
    assert.equal(findInvite(bad), null, bad);
  }
});

test('a link says where its team lives, never an id', () => {
  assert.equal(hostOf(LINK), 'app.dispatch.foo');
  assert.equal(hostOf('dispatch-join:tm-1@m-0a1b2c#abc'), 'a teammate’s machine');
});

const d = (id, name, more = {}) => ({ id, name, ...more });

test('a team is named by who else is on it, only when there are several', () => {
  const a = { team: 'tm-a', devices: [d('1', 'Wyat', { me: true }), d('2', 'Hadi'), d('3', 'Sam')] };
  const b = { team: 'tm-b', devices: [d('1', 'Wyat', { me: true })] };
  assert.equal(teamTitle(a, [a]), 'Your team');
  assert.equal(teamTitle(a, [a, b]), 'With Hadi and Sam');
  assert.equal(teamTitle(b, [a, b]), 'Just you');
  const big = { team: 'tm-c', devices: [d('1', 'Wyat', { me: true }), d('2', 'A'), d('3', 'B'), d('4', 'C'), d('5', 'D')] };
  assert.equal(teamTitle(big, [a, big]), 'With A, B and 2 more');
});

test('this device first, then who is online, then by name', () => {
  const team = {
    team: 'tm-a',
    devices: [
      d('2', 'Zed', { presence: { state: 'online' } }),
      d('3', 'Amy'),
      d('1', 'Wyat', { me: true }),
      d('4', 'Bo', { presence: { state: 'away' } }),
    ],
  };
  assert.deepEqual(
    devicesInOrder(team).map((x) => x.name),
    ['Wyat', 'Zed', 'Bo', 'Amy']
  );
});

test('reachable hosts come first and say what they are', () => {
  const got = hostChoices([
    { name: 'box', status: { state: 'down' } },
    { name: 'hub', server: 'https://app.dispatch.foo', status: { state: 'up' } },
    { name: 'mini', status: { state: 'connecting' } },
    { name: 'rail', cloud: 'railway', status: { state: 'up' } },
  ]);
  assert.deepEqual(got, [
    { name: 'hub', about: 'Server', ok: true },
    { name: 'rail', about: 'Cloud machine', ok: true },
    { name: 'box', about: 'Machine, not reachable', ok: false },
    { name: 'mini', about: 'Machine, connecting', ok: false },
  ]);
});

test('an address becomes a server or an SSH target, and a short name', () => {
  assert.deepEqual(machineFrom('https://app.dispatch.foo/'), { server: 'https://app.dispatch.foo' });
  assert.deepEqual(machineFrom('me@box.local'), { target: 'me@box.local' });
  assert.deepEqual(machineFrom('box'), { target: 'box' });
  assert.equal(machineFrom('ftp://x'), null);
  assert.equal(machineFrom('two words'), null);
  assert.equal(machineFrom('  '), null);
});

test('an address that could pass as an option, or hides characters, is refused', () => {
  for (const bad of [
    '-oProxyCommand=sh',
    '--help',
    '-',
    'me@-oProxyCommand=sh',
    ' me@box',
    'me@box\n',
    'me@box\t',
    'me@\u0000box',
    'me@box\u0007',
    'me@box\u007f',
    'me@box\u0085',
    'https://app.dispatch.foo\r',
    'https://app.dispatch.foo/\u0000',
  ]) {
    assert.equal(machineFrom(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual(machineFrom('me@box-1.local'), { target: 'me@box-1.local' });
  assert.equal(machineName('https://app.dispatch.foo'), 'app');
  assert.equal(machineName('me@box.local'), 'box');
  assert.equal(machineName('Studio_Mac'), 'studio-mac');
});

test('only an unknown server host offers adding it, named in full', () => {
  const why = 'this core cannot reach the machine hosting the team (https://app.dispatch.foo:8443) `machine add` it first';
  const link = 'dispatch-join:tm-1@https://app.dispatch.foo:8443/team#c2VjcmV0';
  assert.equal(serverToAdd(link, why), 'https://app.dispatch.foo:8443/team');
  assert.equal(serverToAdd(link, 'the invite was already used'), null);
  assert.equal(serverToAdd('dispatch-join:tm-1@m-0a1b2c#abc', why), null);
});

test('how long a link works, in hours then days', () => {
  const now = 1_000_000_000;
  assert.equal(worksFor(now + 72 * 3_600_000, now), '3 days');
  assert.equal(worksFor(now + 5 * 3_600_000, now), '5 hours');
  assert.equal(worksFor(now + 10, now), '1 hour');
});

test('only a missing team.leave reads as an older core', () => {
  assert.equal(lacksLeave('the core has no method `team.leave`'), true);
  assert.equal(lacksLeave(new Error('the core has no method `team.leave`')), true);
  assert.equal(lacksLeave('you are the team’s only device'), false);
});
