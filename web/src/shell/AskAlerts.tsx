// Tells the person about asks outside the window: a notification for each new
// one (its question, what it does, who asks), the count on the Dock icon, and,
// when a notification brings the window forward, that ask opened above the
// Overseer's composer (never a terminal). And about runs that finish while
// the person is elsewhere: ready to merge, or failed (`run-alerts.ts`). And
// of the morning brief, when it comes (`panels/overseer/brief.ts`).
import { invoke } from '@tauri-apps/api/core';
import { useEffect, useRef } from 'react';

import { askView, isAsk } from '@/components/asks';
import { useNamer } from '@/components/attention';
import { inTauri, type Line, useCoreEvent, useCoreState, useOverseer } from '@/core/store';
import { briefAlert } from '@/panels/overseer/brief';
import { show } from '@/shell/nav';

import { askToOpen, newAsks, NOTHING_SEEN, type Seen } from './ask-alerts';
import { runKinds } from './run-alert-choice';
import { newRuns, NO_RUNS_SEEN, runAlert, runNews, type RunSeen } from './run-alerts';

/** The brief as a thing to open: it waits until it is opened. */
const BRIEF = 'brief';

export function AskAlerts() {
  const overseer = useOverseer();
  const connected = useCoreState().state === 'connected';
  const items = overseer.items;
  const namer = useNamer();
  const seen = useRef<Seen>(NOTHING_SEEN);
  const seenRuns = useRef<RunSeen>(NO_RUNS_SEEN);
  const last = useRef<{ item: string; atMs: number; open: () => void } | null>(null);
  const waiting = useRef<ReadonlySet<string>>(new Set());
  const asks = items.filter(isAsk);
  const ids = asks.map((a) => a.item).join(',');
  waiting.current = new Set([BRIEF, ...asks.map((a) => a.item), ...items.flatMap((it) => runNews(it)?.key ?? [])]);
  // Nothing is known of what waits until the core has answered once: its
  // first answer is what already waited, not news.
  const read = connected && (overseer.willing !== null || items.length > 0);
  const finished = items.flatMap((it) => runNews(it)?.key ?? []).join(',');
  // What the effects read, kept current: only a change in what waits (`ids`,
  // `finished`) is news, not names catching up.
  const now = useRef({ asks, items, namer });
  now.current = { asks, items, namer };

  // Runs first: when both are new, coming forward opens the ask.
  useEffect(() => {
    if (!inTauri || !read) return;
    const { items, namer } = now.current;
    const r = newRuns(seenRuns.current, items);
    seenRuns.current = r.seen;
    // In front of the person already: Coming in shows it.
    if (document.hasFocus()) return;
    const kinds = runKinds();
    const runs = r.notify
      .filter((it) => kinds[it.news.kind])
      .map((it) => ({ news: it.news, run: it.run, ...namer(it) }));
    const alert = runAlert(runs);
    if (!alert) return;
    const [one] = runs;
    last.current = {
      item: one.news.key,
      atMs: Date.now(),
      open: () => (runs.length === 1 && one.run ? show('run', { run: one.run }) : show('comingin')),
    };
    void invoke('ask_notify', alert).catch(() => {});
  }, [finished, read]);

  useEffect(() => {
    const { asks, namer } = now.current;
    if (!inTauri) return;
    void invoke('ask_badge', { count: asks.length }).catch(() => {});
    if (!read) return;
    const r = newAsks(seen.current, asks);
    seen.current = r.seen;
    for (const it of r.notify) {
      const v = askView(it);
      const who = namer(it).name;
      // Whose agent asks is in the title already; this says which of yours it is for.
      const by = it.kind === 'connection' ? `For ${who}` : `Asked by ${who}`;
      last.current = { item: it.item, atMs: Date.now(), open: () => show('overseer', { ask: it.item }) };
      void invoke('ask_notify', { title: v.title, body: [v.line, by].filter(Boolean).join('\n') }).catch(
        () => {}
      );
    }
  }, [ids, read]);

  useCoreEvent(['overseer.line'], (e) => {
    const alert = briefAlert((e.params as { line?: Line }).line, Date.now());
    if (!inTauri || !alert || document.hasFocus() || !runKinds().brief) return;
    last.current = { item: BRIEF, atMs: Date.now(), open: () => show('overseer', { project: null }) };
    void invoke('ask_notify', alert).catch(() => {});
  });

  useEffect(() => {
    const forward = () => {
      const to = last.current;
      if (!to || !askToOpen(to, Date.now(), waiting.current)) return;
      last.current = null;
      to.open();
    };
    window.addEventListener('focus', forward);
    return () => window.removeEventListener('focus', forward);
  }, []);
  return null;
}
