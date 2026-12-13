// What the Overseer is writing now, per conversation: a live overlay from
// `overseer.typing`, never stored. The finished words arrive as an
// `overseer.line`, which takes its place.

/** The reply being written, by conversation id. */
export type Typing = Readonly<Record<string, string>>;

type Event = { kind: string; params: Record<string, unknown> };

const without = (t: Typing, id: string): Typing => {
  if (!(id in t)) return t;
  const rest = { ...t };
  delete rest[id];
  return rest;
};

/** The typing overlay after one core event. Set by `overseer.typing`; cleared
 *  by an empty one, by the conversation's next assistant line, or when it
 *  stops thinking. Answers `t` itself when nothing changes. */
export function nextTyping(t: Typing, e: Event): Typing {
  const p = e.params;
  if (e.kind === 'overseer.typing') {
    if (typeof p.conversation !== 'string' || typeof p.text !== 'string') return t;
    if (p.text === '') return without(t, p.conversation);
    return t[p.conversation] === p.text ? t : { ...t, [p.conversation]: p.text };
  }
  if (e.kind === 'overseer.line') {
    const line = p.line as { role?: unknown } | undefined;
    return typeof p.conversation === 'string' && line?.role === 'assistant' ? without(t, p.conversation) : t;
  }
  if (e.kind === 'overseer.changed') {
    const c = p.conversation as { id?: unknown; state?: unknown } | undefined;
    return typeof c?.id === 'string' && c.state !== 'thinking' ? without(t, c.id) : t;
  }
  return t;
}
