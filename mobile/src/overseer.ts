import type { Conversation, ConversationLine, Waiting } from './core';

// The Overseer on the phone, without React: the rows the conversation tab
// draws, from the core's lines (`overseer.conversation`), whether a turn is
// running, and what of the Overseer's waits on this person. Pure, so tests
// pin it down.

/** One row of the conversation, in the shapes the tab draws. */
export type ThreadItem =
  | { key: string; kind: 'message'; role: 'user' | 'assistant'; text: string }
  | { key: string; kind: 'narration'; text: string }
  | { key: string; kind: 'tool'; text: string }
  | { key: string; kind: 'failed'; error: string }
  | { key: string; kind: 'notice'; text: string }
  /** A change or tool call of the Overseer's that waits on this person,
   *  answered with `overseer.answer`. */
  | { key: string; kind: 'confirm'; item: Waiting; tool: string | null }
  /** The reply being written now, from `overseer.typing` (src/typing.ts). */
  | { key: string; kind: 'live'; text: string }
  | { key: string; kind: 'pending' };

/** Whether something waiting on the person is the Overseer's own: a gate
 *  of its session, which names no run. */
export function isOverseers(item: Waiting): boolean {
  return (
    item.kind === 'gate' &&
    (item.run === undefined || item.run === null) &&
    item.todo.startsWith('The Overseer')
  );
}

/** A line as a row; null for what the person need not see. */
function row(line: ConversationLine): ThreadItem | null {
  const key = `l${line.n}`;
  const text = line.text.trim();
  if (text === '') return null;
  switch (line.role) {
    case 'user':
    case 'assistant':
      return { key, kind: 'message', role: line.role, text };
    // The morning brief reads as the Overseer's own words.
    case 'brief':
      return { key, kind: 'message', role: 'assistant', text };
    case 'tool':
      return { key, kind: 'tool', text };
    case 'error':
      return { key, kind: 'failed', error: text };
    case 'report':
      return { key, kind: 'narration', text };
    default:
      return { key, kind: 'notice', text };
  }
}

/** The rows for a conversation: its lines, the Overseer's open asks, and,
 *  while a turn runs, the reply as it is written (`live`) or a working row. */
export function buildThread(
  conversation: Conversation | undefined,
  lines: readonly ConversationLine[],
  waiting: readonly Waiting[],
  live: string | null = null
): ThreadItem[] {
  const rows = lines.flatMap((l) => {
    const r = row(l);
    return r === null ? [] : [r];
  });
  for (const item of waiting.filter(isOverseers)) {
    rows.push({
      key: `w${item.item}`,
      kind: 'confirm',
      item,
      tool: item.asked?.tool ?? null,
    });
  }
  if (conversation?.state === 'thinking')
    rows.push(
      live === null
        ? { key: 'pending', kind: 'pending' }
        : { key: 'live', kind: 'live', text: live }
    );
  return rows;
}

/** The conversation to show: the newest one still open, else none. */
export function current(
  conversations: readonly Conversation[]
): Conversation | undefined {
  return conversations
    .filter((c) => c.state !== 'ended')
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)[0];
}
