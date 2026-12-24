// The answers the Overseer suggests for its last question (the core's
// `Line.replies`), offered above the box until the person says something.
// Pure, for node --test.

export type ReplyLine = { role: string; replies?: readonly string[] };

/** The newest message's replies, while it is the person's turn to speak. */
export function offered(lines: readonly ReplyLine[], state: string | null | undefined): readonly string[] {
  if (state === 'thinking' || state === 'ended') return [];
  const last = lines.findLast((l) => l.role === 'user' || l.role === 'assistant');
  return (last?.role === 'assistant' && last.replies) || [];
}
