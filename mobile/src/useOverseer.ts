import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { Conversation, ConversationLine, Waiting } from './core';
import { buildThread, current, type ThreadItem } from './overseer';
import { useRemote } from './remote';
import { lastAssistant, liveReply, reduceTyping, type Typing } from './typing';

// One Overseer conversation through the tunnel: the core's newest open one
// when the tab opens, or a new one once the person starts over. Its lines
// are read again on `overseer.line` and `overseer.changed`; the Overseer's
// own asks (a change it wants to make, a tool call it parks on) come from
// `overseer.attention` and are answered with `overseer.answer`. The reply
// being written shows as it grows, from `overseer.typing` (src/typing.ts).

export interface OverseerView {
  conversation: Conversation | undefined;
  rows: ThreadItem[];
  /** False until the first read has answered. */
  loaded: boolean;
  error: string | null;
  /** Which ask is being answered, so its buttons lock. */
  deciding: string | null;
  /** Sends a line: the core opens a conversation first when there is none. */
  send(text: string): Promise<void>;
  /** Ends the conversation; the next line opens a new one. */
  startOver(): Promise<void>;
  decide(item: Waiting, choice: string): Promise<void>;
  refresh(): Promise<void>;
}

const OVERSEER_EVENTS = new Set([
  'overseer.line',
  'overseer.changed',
  'overseer.flagged',
  'overseer.action',
]);

export function useOverseer(): OverseerView {
  const { client, status, subscribe } = useRemote();
  const [conversation, setConversation] = useState<Conversation>();
  const [lines, setLines] = useState<ConversationLine[]>([]);
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [typing, setTyping] = useState<Typing | null>(null);
  // A conversation belongs to one Mac: a new client starts from scratch.
  useEffect(() => {
    setConversation(undefined);
    setLines([]);
    setWaiting([]);
    setTyping(null);
  }, [client]);
  const lastRef = useRef(-1);
  lastRef.current = lastAssistant(lines);
  const idRef = useRef<string | null>(null);
  idRef.current = conversation?.id ?? null;

  const refresh = useCallback(async () => {
    if (client === null) return;
    try {
      const [{ conversations }, attention] = await Promise.all([
        client.call('overseer.conversations', {}),
        client.call('overseer.attention', {}),
      ]);
      const open = current(conversations);
      setWaiting(attention.items);
      if (open === undefined) {
        setConversation(undefined);
        setLines([]);
      } else {
        const read = await client.call('overseer.conversation', {
          conversation: open.id,
        });
        setConversation(read.conversation);
        setLines(read.lines);
      }
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoaded(true);
    }
  }, [client]);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  const ready = status.kind === 'ready';
  useEffect(() => {
    if (ready) void refresh();
  }, [ready, refresh]);

  // A burst of lines while the Overseer writes collapses into one read.
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const off = subscribe((event) => {
      setTyping((now) => reduceTyping(now, event, lastRef.current));
      if (!OVERSEER_EVENTS.has(event.type) || pending.current !== null) return;
      pending.current = setTimeout(() => {
        pending.current = null;
        void refreshRef.current();
      }, 200);
    });
    return () => {
      off();
      if (pending.current !== null) clearTimeout(pending.current);
      pending.current = null;
    };
  }, [subscribe]);

  const send = useCallback(
    async (text: string) => {
      if (client === null) throw new Error('Not connected');
      const said = await client.call('overseer.say', {
        text,
        ...(conversation === undefined
          ? {}
          : { conversation: conversation.id }),
      });
      setConversation(said);
      await refresh();
    },
    [client, conversation, refresh]
  );

  const startOver = useCallback(async () => {
    if (client === null || conversation === undefined) return;
    await client.call('overseer.end', { conversation: conversation.id });
    setConversation(undefined);
    setLines([]);
    setTyping(null);
  }, [client, conversation]);

  const decide = useCallback(
    async (item: Waiting, choice: string) => {
      if (client === null) return;
      setDeciding(item.item);
      try {
        await client.call('overseer.answer', { item: item.item, choice });
        await refresh();
      } finally {
        setDeciding(null);
      }
    },
    [client, refresh]
  );

  const rows = useMemo(
    () =>
      buildThread(
        conversation,
        lines,
        waiting,
        liveReply(typing, conversation, lines)
      ),
    [conversation, lines, waiting, typing]
  );

  return {
    conversation,
    rows,
    loaded,
    error,
    deciding,
    send,
    startOver,
    decide,
    refresh,
  };
}
