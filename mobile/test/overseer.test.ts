import { describe, expect, test } from 'bun:test';

import type { Conversation, ConversationLine, Waiting } from '../src/core';
import { buildThread, current, isOverseers } from '../src/overseer';

function conversation(over: Partial<Conversation> = {}): Conversation {
  return {
    id: 'c-1',
    agent: 'claude',
    state: 'idle',
    spentUsd: 0,
    turns: 1,
    createdAtMs: 1,
    updatedAtMs: 1,
    ...over,
  };
}

const line = (n: number, role: string, text: string): ConversationLine => ({
  n,
  role,
  text,
  delivered: true,
  atMs: n,
});

const ask: Waiting = {
  item: 'm-9',
  kind: 'gate',
  run: null,
  gateType: 'overseer-action',
  todo: 'The Overseer waits on you: a overseer-action gate, m-9.',
  choices: ['confirm', 'cancel'],
  method: 'gate.answer',
  asked: { source: 'overseer', text: 'Create task: fix login' },
  atMs: 5,
};

describe('the Overseer thread', () => {
  test('draws each role as its row and skips empty lines', () => {
    const rows = buildThread(
      conversation(),
      [
        line(1, 'user', 'what is stuck?'),
        line(2, 'tool', 'overseer.stuck'),
        line(3, 'assistant', 'Nothing.'),
        line(4, 'notice', 'Run r-1 landed.'),
        line(5, 'error', 'the agent stopped'),
        line(6, 'assistant', '  '),
      ],
      []
    );
    expect(rows.map((r) => r.kind)).toEqual([
      'message',
      'tool',
      'message',
      'notice',
      'failed',
    ]);
  });

  test('shows the Overseer’s own asks as cards, and nothing of a run’s', () => {
    const runGate = { ...ask, item: 'm-1', run: 'r-1', todo: 'Run r-1 …' };
    const rows = buildThread(conversation(), [], [ask, runGate]);
    expect(rows).toEqual([
      { key: 'wm-9', kind: 'confirm', item: ask, tool: null },
    ]);
    expect(isOverseers(runGate)).toBe(false);
  });

  test('ends with a working row while a turn runs', () => {
    const rows = buildThread(conversation({ state: 'thinking' }), [], []);
    expect(rows.at(-1)?.kind).toBe('pending');
  });
});

describe('the conversation shown', () => {
  test('is the newest one still open', () => {
    const shown = current([
      conversation({ id: 'old', updatedAtMs: 1 }),
      conversation({ id: 'ended', state: 'ended', updatedAtMs: 9 }),
      conversation({ id: 'new', updatedAtMs: 5 }),
    ]);
    expect(shown?.id).toBe('new');
    expect(current([conversation({ state: 'ended' })])).toBeUndefined();
  });
});
