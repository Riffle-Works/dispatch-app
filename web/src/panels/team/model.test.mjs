// node --test web/src/panels/team/model.test.mjs  (Node 22.6+ strips the types)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  devicesInOrder,
  findInvite,
  AGENT_PROMPT,
  freeName,
  freeProjectName,
  HOSTED,
  hostedMachine,
  hostOf,
  lacksLeave,
  machineFrom,
  machineName,
  needsSignIn,
  places,
  projectRows,
  railwayNote,
  outOfReach,
  wasRemoved,
  withPresence,
  readyMachine,
  recoveryPhrase,
  serverToAdd,
  sharedWord,
  joinNext,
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

const up = (name, more = {}) => ({ name, status: { state: 'up' }, ...more });

test('the machine linked to Dispatch’s server is found, whatever its name or trailing slash', () => {
  assert.equal(hostedMachine([up('box'), up('hub', { server: `${HOSTED}/` })])?.name, 'hub');
  assert.equal(hostedMachine([up('hub', { server: 'https://app.dispatch.foo' })]), null);
  assert.equal(hostedMachine([]), null);
});

test('a new machine never takes a name already used', () => {
  assert.equal(freeName('dispatch', [up('box')]), 'dispatch');
  assert.equal(freeName('dispatch', [up('dispatch'), up('dispatch-2')]), 'dispatch-3');
});

test('a link down for want of a sign-in is told apart from one that is just down', () => {
  assert.ok(needsSignIn('this core is not signed in to https://team.dispatch.foo: run `dispatch-core server login …`'));
  assert.ok(needsSignIn('the server refused this device: sign this core in again'));
  assert.ok(!needsSignIn('reach the server: connection refused'));
  assert.ok(!needsSignIn(null));
});

test('your own server offers linked machines, then SSH hosts, then Railway, each once, then a server by address', () => {
  const check = { sshHosts: ['box', 'me@mini.local', '-oProxyCommand=x', 'rail'], railway: { installed: true, signedIn: true } };
  const got = places(check, [
    up('rail', { cloud: 'railway' }),
    up('hub', { server: HOSTED }),
    { name: 'old', status: { state: 'down' } },
    up('box'),
  ]);
  assert.deepEqual(
    got.map((p) => [p.label, p.about, p.how]),
    [
      ['box', 'Set up already', { machine: 'box' }],
      ['rail', 'Set up already', { machine: 'rail' }],
      ['me@mini.local', 'Your machine, over SSH', { ssh: 'me@mini.local' }],
      ['Railway', 'A new server in your Railway account', { railway: true }],
      ['A Dispatch server', 'By its address', { address: true }],
    ]
  );
  const onlyAddress = [{ key: 'address', label: 'A Dispatch server', about: 'By its address', how: { address: true } }];
  assert.deepEqual(places(null, []), onlyAddress);
  assert.deepEqual(places({ sshHosts: [], railway: { installed: true, signedIn: false } }, []), onlyAddress);
});

test('a Railway that is not signed in is said, one that is not there is not', () => {
  assert.match(railwayNote({ sshHosts: [], railway: { installed: true, signedIn: false } }), /not signed in/);
  assert.equal(railwayNote({ sshHosts: [], railway: { installed: false, signedIn: false } }), null);
  assert.equal(railwayNote({ sshHosts: [], railway: { installed: true, signedIn: true } }), null);
  assert.equal(railwayNote(null), null);
});

test('the machine an agent set up is the new one that answers', () => {
  const before = ['box'];
  assert.equal(readyMachine(before, [up('box')]), null);
  assert.equal(readyMachine(before, [up('box'), { name: 'team', status: { state: 'connecting' } }]), null);
  assert.equal(readyMachine(before, [up('box'), up('hub', { server: HOSTED })]), null);
  assert.equal(readyMachine(before, [up('box'), up('team', { cloud: 'railway' })]), 'team');
});

test('the agent walks the person through it, sets up the machine only, and never creates the team', () => {
  // The person reads it in the chat: plain words, no tool names.
  assert.doesNotMatch(AGENT_PROMPT, /cloud_|_check|_add|\.check|\.add|`/);
  // It helps choose where the server lives instead of naming one.
  assert.doesNotMatch(AGENT_PROMPT, /Railway/);
  assert.match(AGENT_PROMPT, /Walk me through/);
  assert.match(AGENT_PROMPT, /options that fit/);
  assert.match(AGENT_PROMPT, /Do not create the team yourself/);
  assert.match(AGENT_PROMPT, /Copy no sign-ins/);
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

test('Join links, then signs in, by itself; only a server not Dispatch’s own is asked about first', () => {
  const hosted = 'dispatch-join:tm-1@https://team.dispatch.foo#c2VjcmV0';
  const other = 'dispatch-join:tm-1@https://box.example.com#c2VjcmV0';
  const unreachable = 'this core cannot reach the machine hosting the team (https://team.dispatch.foo)';
  assert.deepEqual(joinNext(hosted, unreachable), { step: 'add', server: 'https://team.dispatch.foo', ask: false });
  assert.deepEqual(joinNext(other, unreachable), { step: 'add', server: 'https://box.example.com', ask: true });
  assert.deepEqual(joinNext(hosted, 'machine dispatch: this core is not signed in to https://team.dispatch.foo'), {
    step: 'signIn',
    server: 'https://team.dispatch.foo',
  });
  assert.equal(joinNext(hosted, 'the invite was used, it expired, or it never existed'), null);
  assert.equal(joinNext('dispatch-join:tm-1@m-0a1b2c#abc', unreachable), null, 'a team on a core');
});

test('the host’s device list keeps the presence team.members knew', () => {
  const kept = [{ id: 'a', presence: { state: 'online' } }, { id: 'b', presence: null }];
  const fresh = [{ id: 'a', name: 'Ada' }, { id: 'b', name: 'Bob' }, { id: 'c', name: 'Cy' }];
  assert.deepEqual(
    withPresence(fresh, kept).map((d) => [d.id, d.presence?.state ?? null]),
    [
      ['a', 'online'],
      ['b', null],
      ['c', null],
    ]
  );
});

test('a recovery phrase is its 24 words, however it was written down', () => {
  const words = Array.from({ length: 24 }, (_, i) => `w${'abcdefghijklmnopqrstuvwx'[i]}`);
  const phrase = words.join(' ');
  assert.equal(recoveryPhrase(phrase), phrase);
  assert.equal(recoveryPhrase(`  ${words.join('\n')}  `), phrase);
  assert.equal(recoveryPhrase(words.map((w, i) => `${i + 1}. ${w.toUpperCase()}`).join(' ')), phrase);
  assert.equal(recoveryPhrase(words.slice(1).join(' ')), null, 'too few');
  assert.equal(recoveryPhrase(`${phrase} extra`), null, 'too many');
  assert.equal(recoveryPhrase(''), null);
});

test('a team lists what a teammate shared first, then shared, then only here', () => {
  const list = {
    machine: 'team.dispatch.foo',
    projects: [
      { project: 'sp-1', name: 'web', here: 'p-web', waiting: 2 },
      { project: 'sp-2', name: 'api', by: 'bob', waiting: 0 },
      { project: 'sp-3', name: ' ', waiting: 0 },
    ],
  };
  const mine = [
    { id: 'p-web', name: 'web', home: { machine: 'team.dispatch.foo', project: 'sp-1' } },
    { id: 'p-notes', name: 'notes' },
    { id: 'p-other', name: 'other', home: { machine: 'mini', project: 'p-9' } },
  ];
  assert.deepEqual(
    projectRows(list, mine).map((r) => [r.name, r.kind]),
    [
      ['api', 'theirs'],
      ['Unnamed project', 'theirs'],
      ['web', 'shared'],
      ['notes', 'mine'],
    ]
  );
  assert.deepEqual(projectRows(null, mine).map((r) => r.name), ['notes']);
});

test('a shared project says what still waits to be sent', () => {
  assert.equal(sharedWord(0), 'Shared');
  assert.equal(sharedWord(1), '1 change waiting');
  assert.equal(sharedWord(3), '3 changes waiting');
});

test('a project added from a team takes a name that is free here', () => {
  assert.equal(freeProjectName('web', []), 'web');
  assert.equal(freeProjectName('web', [{ id: '1', name: 'web' }, { id: '2', name: 'web-2' }]), 'web-3');
});

test('two devices with one name stay told apart, and nobody is online out of reach', () => {
  const kept = [
    { id: 'a', name: 'Mac (1a)', presence: { state: 'connected' } },
    { id: 'b', name: 'Mac (2b)' },
  ];
  const fresh = [{ id: 'a', name: 'Mac' }, { id: 'b', name: 'Mac' }, { id: 'c', name: 'Cy' }];
  assert.deepEqual(withPresence(fresh, kept).map((d) => d.name), ['Mac (1a)', 'Mac (2b)', 'Cy']);
  const gone = outOfReach({ team: 't', devices: kept });
  assert.equal(gone.unreachable, true);
  assert.ok(gone.devices.every((d) => d.presence === null));
  // Off the server's list means removed; not reaching it says nothing.
  assert.equal(wasRemoved({ team: 't', devices: kept }), true);
  assert.equal(wasRemoved(gone), false);
  assert.equal(wasRemoved({ team: 't', devices: [...kept, { id: 'me', me: true }] }), false);
  assert.equal(wasRemoved({ team: 't', devices: [] }), false);
});
