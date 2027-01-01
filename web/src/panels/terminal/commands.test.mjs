// node --test web/src/panels/terminal/commands.test.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createCommands, lacksMethod, startCommand, stateOf } from './commands.ts';

const P = { command: 'read -p "ok? " a\necho "$a"', cwd: '/src/app', conversation: 'o-1' };
const TOO_OLD = new Error('the core has no method `overseer.runCommand`');

/** A core that starts terminals, and answers `overseer.runCommand` with `refuse` when given. */
function core(refuse) {
  const calls = [];
  const terminals = [];
  const call = async (method, params) => {
    calls.push([method, params]);
    if (method === 'overseer.runCommand' && refuse) throw refuse;
    const t = { id: `t${terminals.length + 1}`, startedAtMs: terminals.length + 1, cwd: params.cwd ?? '/home', state: 'live' };
    terminals.push(t);
    return t;
  };
  return { calls, terminals, call };
}
function commands(c) {
  const revealed = [];
  return {
    revealed,
    all: createCommands({
      call: c.call,
      terminals: () => c.terminals,
      started: () => {},
      reveal: (id) => revealed.push(id),
      changed: () => {},
    }),
  };
}

test('the exact command, folder and conversation go to the core', async () => {
  const c = core();
  const r = await startCommand(c.call, P);
  assert.deepEqual(c.calls, [['overseer.runCommand', P]]);
  assert.equal(r.watched, true);
});

test('an older core runs it all the same, and nothing says the Overseer watches', async () => {
  const c = core(TOO_OLD);
  const r = await startCommand(c.call, P);
  assert.deepEqual(c.calls.at(-1), ['terminal.run', { command: P.command, cwd: P.cwd }]);
  assert.equal(r.watched, false);
});

test('any other refusal starts nothing: it may have run', async () => {
  const c = core(new Error('the connection closed'));
  await assert.rejects(startCommand(c.call, P), /connection closed/);
  assert.equal(c.calls.length, 1);
  assert.equal(lacksMethod(new Error('no method `x`')), true);
  assert.equal(lacksMethod(new Error('that conversation has ended')), false);
});

test('with no conversation to tell, or no folder, it is a plain terminal', async () => {
  for (const p of [{ ...P, conversation: null }, { ...P, cwd: null }]) {
    const c = core();
    assert.equal((await startCommand(c.call, p)).watched, false);
    assert.equal(c.calls[0][0], 'terminal.run');
  }
});

test('pressing twice runs once: at the same moment, and while it runs', async () => {
  const c = core();
  const { all, revealed } = commands(c);
  await Promise.all([all.press('b', P), all.press('b', P)]);
  assert.equal(c.calls.length, 1);
  await all.press('b', P);
  assert.equal(c.calls.length, 1);
  assert.deepEqual(revealed, ['t1', 't1']);
  await all.press('other', P);
  assert.equal(c.calls.length, 2, 'another block is its own');
});

test('once it ended it runs again', async () => {
  const c = core();
  const { all } = commands(c);
  await all.press('b', P);
  c.terminals[0].state = 'ended';
  c.terminals[0].exitCode = 1;
  assert.deepEqual(all.state('b', c.terminals), { kind: 'failed', code: 1 });
  await all.press('b', P);
  assert.equal(c.calls.length, 2);
  assert.deepEqual(all.state('b', c.terminals), { kind: 'running' });
  assert.equal(all.last('b').terminal, 't2');
});

test('one that did not start can be pressed again', async () => {
  const c = core(new Error('no such folder'));
  const { all } = commands(c);
  await assert.rejects(all.press('b', P));
  assert.equal(all.state('b', c.terminals), null);
  await assert.rejects(all.press('b', P));
  assert.equal(c.calls.length, 2);
});

test('a later terminal with the same id is not this run', async () => {
  const c = core();
  const { all } = commands(c);
  await all.press('b', P);
  assert.equal(all.state('b', [{ ...c.terminals[0], startedAtMs: 99 }]), null);
});

test('how a command ended', () => {
  const ended = (o) => stateOf({ state: 'ended', ...o });
  assert.deepEqual(stateOf({ state: 'live' }), { kind: 'running' });
  assert.deepEqual(ended({ exitCode: 0, reason: 'exited' }), { kind: 'done' });
  assert.deepEqual(ended({ exitCode: 2, reason: 'exited' }), { kind: 'failed', code: 2 });
  assert.deepEqual(ended({ exitCode: null, reason: 'killed' }), { kind: 'stopped' });
  assert.deepEqual(ended({ exitCode: null, reason: 'lost' }), { kind: 'stopped' });
  assert.deepEqual(ended({ exitCode: null, reason: 'failed' }), { kind: 'failed', code: undefined });
});
