import { describe, expect, test } from 'bun:test';

import type { Conversation, ConversationLine, CoreEvent } from '../src/core';
import { buildThread } from '../src/overseer';
import {
  lastAssistant,
  liveReply,
  reduceTyping,
  type Typing,
} from '../src/typing';

const thinking: Conversation = {
  id: 'c-1',
  agent: 'claude',
  state: 'thinking',
  spentUsd: 0,
  turns: 1,
  createdAtMs: 1,
  updatedAtMs: 1,
};

const line = (n: number, role: string): ConversationLine => ({
  n,
  role,
  text: `line ${n}`,
  delivered: true,
  atMs: n,
});

const typing = (text: string, conversation = 'c-1'): CoreEvent => ({
  seq: 1,
  type: 'overseer.typing',
  conversation,
  text,
});

describe('the reply as it is written', () => {
  test('each event replaces the text and keeps where the reply began', () => {
    let state = reduceTyping(null, typing('Hel'), 4);
    expect(state).toEqual({ conversation: 'c-1', text: 'Hel', after: 4 });
    state = reduceTyping(state, typing('Hello'), 9);
    expect(state).toEqual({ conversation: 'c-1', text: 'Hello', after: 4 });
  });

  test('an empty text ends it, for its own conversation only', () => {
    const state: Typing = { conversation: 'c-1', text: 'Hi', after: 0 };
    expect(reduceTyping(state, typing(''), 0)).toBeNull();
    expect(reduceTyping(state, typing('', 'c-2'), 0)).toBe(state);
  });

  test('an assistant line in its conversation ends it; others do not', () => {
    const state: Typing = { conversation: 'c-1', text: 'Hi', after: 0 };
    const lineEvent = (role: string, conversation = 'c-1'): CoreEvent => ({
      seq: 2,
      type: 'overseer.line',
      conversation,
      line: line(5, role),
    });
    expect(reduceTyping(state, lineEvent('assistant'), 0)).toBeNull();
    expect(reduceTyping(state, lineEvent('tool'), 0)).toBe(state);
    expect(reduceTyping(state, lineEvent('assistant', 'c-2'), 0)).toBe(state);
  });

  test('the conversation leaving thinking ends it', () => {
    const state: Typing = { conversation: 'c-1', text: 'Hi', after: 0 };
    const changed = (s: Conversation['state']): CoreEvent => ({
      seq: 3,
      type: 'overseer.changed',
      conversation: { ...thinking, state: s },
    });
    expect(reduceTyping(state, changed('idle'), 0)).toBeNull();
    expect(reduceTyping(state, changed('thinking'), 0)).toBe(state);
  });

  test('malformed and unrelated events change nothing', () => {
    expect(
      reduceTyping(null, { seq: 1, type: 'overseer.typing', text: 'x' }, 0)
    ).toBeNull();
    expect(
      reduceTyping(
        null,
        { seq: 1, type: 'overseer.typing', conversation: 'c-1' },
        0
      )
    ).toBeNull();
    expect(reduceTyping(null, { seq: 1, type: 'run.changed' }, 0)).toBeNull();
  });
});

describe('liveReply', () => {
  const state: Typing = {
    conversation: 'c-1',
    text: ' Working on it ',
    after: 2,
  };

  test('shows while its conversation thinks and the reply has not landed', () => {
    expect(liveReply(state, thinking, [line(2, 'assistant')])).toBe(
      'Working on it'
    );
  });

  test('hides once a newer assistant line lands or thinking stops', () => {
    expect(liveReply(state, thinking, [line(3, 'assistant')])).toBeNull();
    expect(liveReply(state, { ...thinking, state: 'idle' }, [])).toBeNull();
    expect(liveReply(state, { ...thinking, id: 'c-2' }, [])).toBeNull();
    expect(liveReply(null, thinking, [])).toBeNull();
  });

  test('lastAssistant finds the newest assistant line', () => {
    expect(lastAssistant([])).toBe(-1);
    expect(
      lastAssistant([
        line(1, 'assistant'),
        line(4, 'tool'),
        line(3, 'assistant'),
      ])
    ).toBe(3);
  });

  test('the thread draws the live reply in place of the working row', () => {
    expect(buildThread(thinking, [], [], 'Hel').at(-1)).toEqual({
      key: 'live',
      kind: 'live',
      text: 'Hel',
    });
    expect(buildThread(thinking, [], []).at(-1)?.kind).toBe('pending');
  });
});
