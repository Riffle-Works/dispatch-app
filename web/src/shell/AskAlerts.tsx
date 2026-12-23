// Tells the person about asks outside the window: a notification for each new
// one (its question, what it does, who asks), the count on the Dock icon, and,
// when a notification brings the window forward, that ask opened above the
// Overseer's composer (never a terminal).
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef } from 'react';

import { askView, isAsk } from '@/components/asks';
import { useNamer } from '@/components/attention';
import { inTauri, useOverseer } from '@/core/store';
import { show } from '@/shell/nav';

import { askToOpen, newAsks, NOTHING_SEEN, type Seen } from './ask-alerts';

export function AskAlerts() {
  const items = useOverseer().items;
  const namer = useNamer();
  const seen = useRef<Seen>(NOTHING_SEEN);
  const last = useRef<{ item: string; atMs: number } | null>(null);
  const waiting = useRef<ReadonlySet<string>>(new Set());
  const asks = items.filter(isAsk);
  const ids = asks.map((a) => a.item).join(',');
  // What the effect reads, kept current: only a change in which asks wait
  // (`ids`) is news, not names catching up.
  const now = useRef({ asks, namer });
  now.current = { asks, namer };

  useEffect(() => {
    const { asks, namer } = now.current;
    waiting.current = new Set(asks.map((a) => a.item));
    if (!inTauri) return;
    void invoke('ask_badge', { count: asks.length }).catch(() => {});
    const r = newAsks(seen.current, asks);
    seen.current = r.seen;
    for (const it of r.notify) {
      const v = askView(it);
      const who = namer(it).name;
      // Whose agent asks is in the title already; this says which of yours it is for.
      const by = it.kind === 'connection' ? `For ${who}` : `Asked by ${who}`;
      last.current = { item: it.item, atMs: Date.now() };
      void invoke('ask_notify', { title: v.title, body: [v.line, by].filter(Boolean).join('\n') }).catch(
        () => {}
      );
    }
  }, [ids]);

  useEffect(() => {
    const forward = () => {
      const item = askToOpen(last.current, Date.now(), waiting.current);
      if (!item) return;
      last.current = null;
      show('overseer', { ask: item });
    };
    window.addEventListener('focus', forward);
    return () => window.removeEventListener('focus', forward);
  }, []);
  return null;
}
