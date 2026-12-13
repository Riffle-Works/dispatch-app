import type { Conversation, ConversationLine, CoreEvent } from './core';

// The Overseer's reply as it is written, from the core's `overseer.typing`
// events, without React. Each event carries the whole reply so far; "" says
// nothing is being written. The live line ends when that reply lands as an
// assistant line, when the conversation stops thinking, or on "". A core
// that never sends the event leaves it null.

export interface Typing {
  conversation: string;
  text: string;
  /** The newest assistant line's number when this reply began: a newer
   *  one is the reply landing. */
  after: number;
}

/** The newest assistant line's number among `lines`, -1 when none. */
export function lastAssistant(lines: readonly ConversationLine[]): number {
  let last = -1;
  for (const l of lines) if (l.role === 'assistant' && l.n > last) last = l.n;
  return last;
}

/** The conversation id an event names, as a string or an object. */
function conversationOf(event: CoreEvent): string | null {
  const c = event.conversation;
  if (typeof c === 'string') return c;
  if (c !== undefined && c !== null && typeof c === 'object') return c.id;
  return null;
}

/**
 * The typing state after one core event. `after` is the newest assistant
 * line the phone holds, recorded when a reply starts. Events that say
 * nothing about typing return `state` itself.
 */
export function reduceTyping(
  state: Typing | null,
  event: CoreEvent,
  after: number
): Typing | null {
  const id = conversationOf(event);
  switch (event.type) {
    case 'overseer.typing': {
      if (id === null || typeof event.text !== 'string') return state;
      if (event.text === '') return state?.conversation === id ? null : state;
      return {
        conversation: id,
        text: event.text,
        after: state?.conversation === id ? state.after : after,
      };
    }
    case 'overseer.line': {
      if (state === null || id !== state.conversation) return state;
      const line = event.line as Partial<ConversationLine> | undefined;
      return line?.role === 'assistant' ? null : state;
    }
    case 'overseer.changed': {
      const c = event.conversation;
      if (state === null || typeof c !== 'object' || c === null) return state;
      return c.id === state.conversation && c.state !== 'thinking'
        ? null
        : state;
    }
    default:
      return state;
  }
}

/** The live reply to draw under a conversation's lines, or null: only while
 *  it is that conversation's, it still thinks, and the reply has not landed. */
export function liveReply(
  state: Typing | null,
  conversation: Conversation | undefined,
  lines: readonly ConversationLine[]
): string | null {
  if (state === null || conversation === undefined) return null;
  if (state.conversation !== conversation.id) return null;
  if (conversation.state !== 'thinking') return null;
  if (lastAssistant(lines) > state.after) return null;
  const text = state.text.trim();
  return text === '' ? null : text;
}
