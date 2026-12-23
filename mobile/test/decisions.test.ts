import { describe, expect, test } from 'bun:test';

import type { Waiting } from '../src/core';
import { askerOf, decisionCard } from '../src/decisions';

// Items as `overseer.attention` lists them (dispatch-core flag.rs).
function waiting(over: Partial<Waiting>): Waiting {
  return {
    item: 'm-1',
    kind: 'gate',
    project: 'p-1',
    task: 't-1',
    run: 'r-7',
    gateType: 'tool-approval',
    todo: 'Run r-7 on task t-1 (project p-1) waits on you: a tool-approval gate, m-1. Answer it: approve, approve-session, deny.',
    choices: ['approve', 'approve-session', 'deny'],
    method: 'gate.answer',
    asked: { source: 'run', tool: 'Bash', text: 'pnpm --filter server test' },
    atMs: 1_000,
    ...over,
  };
}

describe('a tool approval card', () => {
  test('shows the command and answers with the gate’s choices', () => {
    const card = decisionCard(waiting({}));
    expect(card.kind).toBe('approval');
    expect(card.title).toBe('Allow Bash?');
    expect(card.code).toBe('pnpm --filter server test');
    expect(card.runId).toBe('r-7');
    expect(card.freeText).toBe(false);
    expect(card.actions.map((a) => [a.label, a.answer.choice, a.tone])).toEqual(
      [
        ['Allow once', 'approve', 'primary'],
        ['Allow for run', 'approve-session', 'plain'],
        ['Deny', 'deny', 'danger'],
      ]
    );
  });

  test('offers only what the gate offers', () => {
    const card = decisionCard(waiting({ choices: ['approve', 'deny'] }));
    expect(card.actions.map((a) => a.label)).toEqual(['Allow once', 'Deny']);
  });

  test('names the task and shows the command exactly', () => {
    const card = decisionCard(
      waiting({
        asked: {
          source: 'run',
          tool: 'Edit',
          text: '/Users/me/.dispatch/worktrees/r-7/src/app.ts',
        },
      }),
      'Fix login'
    );
    expect(card.body).toBe('Fix login');
    expect(card.code).toBe('/Users/me/.dispatch/worktrees/r-7/src/app.ts');
  });
});

describe('an Overseer action', () => {
  test('says what the Overseer wants and confirms or cancels it', () => {
    const card = decisionCard(
      waiting({
        run: null,
        gateType: 'overseer-action',
        todo: 'The Overseer waits on you: a overseer-action gate, m-2.',
        choices: ['confirm', 'cancel'],
        asked: { source: 'overseer', text: 'Start a run on t-9' },
      })
    );
    expect(card.kind).toBe('action');
    expect(card.title).toBe('The Overseer wants to');
    expect(card.body).toBe('Start a run on t-9');
    expect(card.actions.map((a) => a.answer.choice)).toEqual([
      'confirm',
      'cancel',
    ]);
  });
});

describe('a question', () => {
  test('is answered in words', () => {
    const card = decisionCard(
      waiting({
        kind: 'question',
        gateType: null,
        choices: ['reply'],
        method: 'message.reply',
        asked: { source: 'run', text: 'Which library should we use?' },
      })
    );
    expect(card.kind).toBe('question');
    expect(card.title).toBe('A run asks');
    expect(card.body).toBe('Which library should we use?');
    expect(card.freeText).toBe(true);
    expect(card.actions).toEqual([]);
  });
});

describe('a run waiting on the person', () => {
  test('ready to merge: merge or dismiss', () => {
    const card = decisionCard(
      waiting({
        item: 'r-7',
        kind: 'review',
        gateType: null,
        asked: null,
        todo: 'Run r-7 passed its checks and has no pull request.',
        choices: ['merge', 'dismiss'],
        method: 'run.merge',
      })
    );
    expect(card.kind).toBe('run');
    expect(card.title).toBe('Ready to merge');
    expect(card.body).toBe('');
    expect(card.actions.map((a) => a.label)).toEqual(['Merge', 'Dismiss']);
    expect(card.runId).toBe('r-7');
  });

  test('send back needs a reason, so the card leaves it to the run screen', () => {
    const card = decisionCard(
      waiting({
        item: 'r-7',
        kind: 'checks-failed',
        gateType: null,
        asked: null,
        choices: ['send-back', 'dismiss'],
      })
    );
    expect(card.actions.map((a) => a.answer.choice)).toEqual(['dismiss']);
  });
});

describe('a security card', () => {
  const item = waiting({
    item: 'r-7',
    kind: 'security',
    gateType: null,
    asked: null,
    choices: ['send-back', 'dismiss'],
  });

  test('counts its run’s issues and sends them back to fix', () => {
    const card = decisionCard(item, 'APP-7 Login', 2);
    expect(card.title).toBe('2 security issues');
    expect(card.body).toBe('APP-7 Login');
    expect(card.actions.map((a) => [a.label, a.answer.choice, a.tone])).toEqual([
      ['Send back to fix', 'send-back', 'primary'],
      ['Dismiss', 'dismiss', 'plain'],
    ]);
  });

  test('says one issue in the singular, and no count when unknown', () => {
    expect(decisionCard(item, null, 1).title).toBe('1 security issue');
    expect(decisionCard(item).title).toBe('Security issues');
  });
});

describe('askerOf', () => {
  test('names a run, the Overseer, or a session', () => {
    expect(askerOf(waiting({}))).toBe('A run');
    expect(askerOf(waiting({ run: null, todo: 'The Overseer waits…' }))).toBe(
      'The Overseer'
    );
    expect(askerOf(waiting({ run: null, todo: 'A session waits…' }))).toBe(
      'A session'
    );
  });
});

describe("a teammate's agent asking to reach yours", () => {
  const ask = (connection: Partial<NonNullable<Waiting['connection']>>) =>
    waiting({
      item: 'cn-1',
      kind: 'connection',
      run: null,
      task: null,
      gateType: null,
      asked: null,
      choices: ['allow', 'deny'],
      method: 'connection.answer',
      connection: {
        who: 'Bob',
        from: 'agent:d-1/s-1',
        to: 'agent:me/s-2',
        messages: ['Which port does the API use?'],
        ...connection,
      },
    });

  test('says who asks and shows every message', () => {
    const card = decisionCard(ask({ messages: ['One', 'Two'] }));
    expect(card.kind).toBe('connection');
    expect(card.title).toBe("Bob's agent wants to talk to yours");
    expect(card.code).toBe('One\n\nTwo');
    expect(card.actions.map((a) => [a.label, a.answer.choice, a.tone])).toEqual(
      [
        ['Allow', 'allow', 'primary'],
        ['Deny', 'deny', 'danger'],
      ]
    );
  });

  test('says why the Overseer passed it on', () => {
    const card = decisionCard(ask({ note: 'It asks for a password.' }));
    expect(card.body).toBe('From the Overseer: It asks for a password.');
  });

  test('names a person apart from their agent, and one with no name', () => {
    expect(decisionCard(ask({ from: 'human:d-1' })).title).toBe(
      'Bob wants to write to your agent'
    );
    expect(decisionCard(ask({ who: null })).title).toBe(
      "A teammate's agent wants to talk to yours"
    );
  });
});
