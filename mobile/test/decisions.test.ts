import { describe, expect, test } from 'bun:test';

import type { Waiting } from '../src/core';
import { askerOf, decisionCard, shortPaths } from '../src/decisions';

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

  test('names the task and shortens paths inside the run’s worktree', () => {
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
    expect(card.code).toBe('src/app.ts');
  });
});

describe('shortPaths', () => {
  test("drops this run's worktree root from its paths", () => {
    expect(
      shortPaths(
        'cat /Users/me/.dispatch/worktrees/r-1a2b/mobile/src/ui.tsx',
        'r-1a2b'
      )
    ).toBe('cat mobile/src/ui.tsx');
    expect(
      shortPaths('diff /x/worktrees/r-1/a.ts "/x/worktrees/r-1/b c.ts"', 'r-1')
    ).toBe('diff a.ts "b c.ts"');
  });

  test('the worktree itself reads as `.`', () => {
    expect(shortPaths('cd /Users/me/worktrees/r-9 && ls', 'r-9')).toBe(
      'cd . && ls'
    );
  });

  test("leaves other runs' worktrees, URLs and mid-token text alone", () => {
    const other = 'cp /x/worktrees/r-2/a /x/worktrees/r-1/a';
    expect(shortPaths(other, 'r-1')).toBe('cp /x/worktrees/r-2/a a');
    const url = 'curl https://evil.example/worktrees/r-1/x';
    expect(shortPaths(url, 'r-1')).toBe(url);
    const glued = 'rm -rf x/x/worktrees/r-1/a';
    expect(shortPaths(glued, 'r-1')).toBe(glued);
    expect(shortPaths('ls /tmp/worktree/a', 'r-1')).toBe('ls /tmp/worktree/a');
    expect(shortPaths('/x/worktrees/r-1/a', null)).toBe('/x/worktrees/r-1/a');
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
