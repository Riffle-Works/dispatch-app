import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { Conversation, Waiting } from './core';
import { buildThread, type ThreadItem } from './overseer';
import { NOTHING, TalkFeed, type TalkView } from './overseerFeed';
import { useRemote } from './remote';
import { lastAssistant, liveReply, reduceTyping, type Typing } from './typing';

// One Overseer conversation through the tunnel: the core's newest open one
// when the tab opens, or a new one once the person starts over. Its lines
// come with `overseer.line` and its state with `overseer.changed`
// (src/overseerFeed.ts); the Overseer's own asks (a change it wants to
// make, a tool call it parks on) come from `overseer.attention` and are
// answered with `overseer.answer`. The reply being written shows as it
// grows, from `overseer.typing` (src/typing.ts).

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

export function useOverseer(): OverseerView {
  const { client, status, missed, subscribe } = useRemote();
  const [view, setView] = useState<TalkView>(NOTHING);
  const [feed, setFeed] = useState<TalkFeed | null>(null);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [typing, setTyping] = useState<Typing | null>(null);
  // A conversation belongs to one Mac: a new client starts from scratch.
  useEffect(() => {
    setView(NOTHING);
    setTyping(null);
    if (client === null) return;
    const next = new TalkFeed(client, setView);
    setFeed(next);
    return () => {
      next.stop();
      setFeed(null);
    };
  }, [client]);
  const { conversations, shown, lines } = view.talk;
  const { waiting, loaded, error } = view;
  const conversation = conversations.find((c) => c.id === shown);
  const lastRef = useRef(-1);
  lastRef.current = lastAssistant(lines);

  useEffect(
    () =>
      subscribe((event) => {
        setTyping((now) => reduceTyping(now, event, lastRef.current));
        feed?.push(event);
      }),
    [subscribe, feed]
  );

  const refresh = useCallback(async () => {
    await feed?.refresh();
  }, [feed]);

  // Again when the core dropped events: lines may be among them.
  const ready = status.kind === 'ready';
  useEffect(() => {
    if (ready) void refresh();
  }, [ready, missed, refresh]);

  const send = useCallback(
    async (text: string) => {
      if (feed === null) throw new Error('Not connected');
      await feed.say(text);
    },
    [feed]
  );

  const startOver = useCallback(async () => {
    if (feed === null) return;
    await feed.end();
    setTyping(null);
  }, [feed]);

  const decide = useCallback(
    async (item: Waiting, choice: string) => {
      if (client === null) return;
      setDeciding(item.item);
      try {
        await client.call('overseer.answer', { item: item.item, choice });
        await feed?.readWaiting();
      } finally {
        setDeciding(null);
      }
    },
    [client, feed]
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
