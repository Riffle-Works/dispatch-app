// The webview's copy of the core's state. Rust owns the mirror (the `model`
// crate, the same one the GPUI window used) and pushes what an event changed
// in its lists; this file stores them and lets React read them. Nothing here
// refetches: data streams in, so a panel reads local state and never spins.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

import { type Batch, createBatch, type ListsMsg, nextFrame, type Whole } from './batch';
import type { CoreMethod, CoreMethods } from './methods.gen';
import type { RunLogMsg } from './runlog';

export type CoreState =
  | { state: 'looking' }
  | { state: 'starting'; bin: string }
  /** `machine`: the server Dispatch runs on, when not this Mac (`core/place.ts`). */
  | { state: 'connected'; session: string; version: string; socket: string; machine?: string }
  | { state: 'missing'; looked: string[]; install: string }
  | { state: 'down'; error: string; machine?: string };

export type Task = CoreMethods['task.list']['result']['tasks'][number];
export type Run = CoreMethods['run.list']['result']['runs'][number];
export type Project = { id: string; name?: string; path?: string; [k: string]: unknown };
export type Line = CoreMethods['overseer.conversation']['result']['lines'][number];
export type Conversation = CoreMethods['overseer.conversation']['result']['conversation'];
export type Briefs = CoreMethods['overseer.brief.get']['result'];
export type Item = CoreMethods['overseer.attention']['result']['items'][number];
export type Watch = CoreMethods['watch.list']['result']['watches'][number];
export type MachineStatus = CoreMethods['machine.status']['result'];

export interface Overseer {
  conversation: Conversation | null;
  lines: Line[];
  items: Item[];
  willing: boolean | null;
  leads: unknown[];
  machine: string | null;
}

/** The snapshot's lists, by name (`model::mirror::LISTS`, plus `teammates`). */
export type ListName =
  | 'projects'
  | 'terminals'
  | 'sessions'
  | 'channels'
  | 'tasks'
  | 'claims'
  | 'runs'
  | 'docs'
  | 'memory'
  | 'followups'
  | 'watches'
  | 'teammates';

export interface Snapshot {
  core: CoreState;
  seq: number;
  lists: Partial<Record<ListName, unknown[]>>;
  overseer: Overseer;
}

const empty: Snapshot = {
  core: { state: 'looking' },
  seq: 0,
  lists: {},
  overseer: { conversation: null, lines: [], items: [], willing: null, leads: [], machine: null },
};

let snap: Snapshot = empty;
let loaded = false;
const subs = new Set<() => void>();
const set = (next: Partial<Snapshot>) => {
  snap = { ...snap, ...next };
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};

export const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

type EventMsg = { seq: number; kind: string; params: Record<string, unknown> };
const eventSubs = new Set<(e: EventMsg) => void>();
const runLogSubs = new Set<(msg: RunLogMsg<unknown>) => void>();

// The feed's lists and events, applied once per frame (`batch.ts`): one store
// change and one render for a burst, however many messages it had.
const feed: Batch<EventMsg> = createBatch(
  (l, events) => {
    if (l) set({ seq: l.seq, lists: l.lists as Snapshot['lists'] });
    for (const e of events) eventSubs.forEach((f) => f(e));
  },
  nextFrame,
  () => void invoke<Whole>('snapshot').then(feed.snapshot, feed.unread)
);

/** Starts listening, then reads what Rust already has. Call once, before render. */
export async function connect() {
  if (!inTauri) return;
  await Promise.all([
    listen<CoreState>('core://state', (e) => set({ core: e.payload })),
    listen<ListsMsg>('core://lists', (e) => feed.lists(e.payload)),
    listen<Overseer>('core://overseer', (e) => set({ overseer: e.payload })),
    listen<EventMsg>('core://event', (e) => feed.event(e.payload)),
    listen<RunLogMsg<unknown>>('core://runlog', (e) => runLogSubs.forEach((f) => f(e.payload))),
  ]);
  const first = await invoke<Snapshot & Whole>('snapshot');
  set({ core: first.core, overseer: first.overseer });
  feed.snapshot(first);
  loaded = true;
}

/** Calls `f` with the projects once the core has sent its list, or with
 *  `null` after `ms` without one. Outside React, for one decision at launch. */
export function whenProjects(ms: number, f: (projects: Project[] | null) => void) {
  let done = false;
  const finish = (v: Project[] | null) => {
    if (done) return;
    done = true;
    unsub();
    clearTimeout(timer);
    f(v);
  };
  const check = () => {
    const list = snap.lists.projects;
    if (list) finish(list as Project[]);
  };
  const unsub = subscribe(check);
  const timer = setTimeout(() => finish(null), ms);
  check();
}

/** The core's state now, outside React. */
export const coreNow = () => snap.core;

/** Whether the first snapshot has arrived from Rust. */
export const isLoaded = () => loaded;

/** Reads a slice of the core's state; re-renders only when it changes. */
export function useCore<T>(pick: (s: Snapshot) => T): T {
  return useSyncExternalStore(subscribe, () => pick(snap));
}

const none: unknown[] = [];
/** One of the snapshot's lists, kept current by events. */
export function useList<T = unknown>(name: ListName): T[] {
  return useCore((s) => (s.lists[name] ?? none) as T[]);
}

/** A list as the store holds it now: for a decision outside render. */
export const listNow = <T,>(name: ListName) => (snap.lists[name] ?? none) as T[];

export const useProjects = () => useList<Project>('projects');
export const useTasks = () => useList<Task>('tasks');
export const useRuns = () => useList<Run>('runs');
/** The runs as the store holds them now: for a click's decision outside render. */
export const runsNow = () => listNow<Run>('runs');

// One map per task list, however many rows ask for it.
const keysOf = new WeakMap<object, ReadonlyMap<string, string>>();

/** Each task's key (`APP-3`) by id, so a row can show it instead of the id. */
export function useTaskKeys(): ReadonlyMap<string, string> {
  const tasks = useTasks();
  return useMemo(() => {
    let m = keysOf.get(tasks);
    if (m === undefined) {
      const made = new Map<string, string>();
      for (const t of tasks) if (t.key) made.set(t.id, t.key);
      keysOf.set(tasks, (m = made));
    }
    return m;
  }, [tasks]);
}

export const useOverseer = () => useCore((s) => s.overseer);
export const useCoreState = () => useCore((s) => s.core);

/** A core method by name, typed from the core's schema. */
export function call<M extends CoreMethod>(
  method: M,
  params: CoreMethods[M]['params']
): Promise<CoreMethods[M]['result']> {
  return invoke('call', { method, params });
}

/** Runs `f` for every core event whose kind starts with one of `kinds`. */
export function useCoreEvent(kinds: string[], f: (e: EventMsg) => void) {
  const ref = useRef(f);
  ref.current = f;
  const key = kinds.join(',');
  useEffect(() => {
    const on = (e: EventMsg) => {
      if (kinds.some((k) => e.kind.startsWith(k))) ref.current(e);
    };
    eventSubs.add(on);
    return () => void eventSubs.delete(on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/** Like `useCoreEvent`, outside React: returns the function that stops it. */
export function onCoreEvent(kinds: string[], f: (e: EventMsg) => void): () => void {
  const on = (e: EventMsg) => {
    if (kinds.some((k) => e.kind.startsWith(k))) f(e);
  };
  eventSubs.add(on);
  return () => void eventSubs.delete(on);
}

/** Follows a run's log while `f` listens: `f` gets the log as `run_log` has
 *  it (null until the host has read it), then each `core://runlog` message
 *  for the run, to fold in with `applyRunLog`. The returned function stops
 *  following. Throws (as a rejected first read) where the host has no
 *  `run_log`, as under the dev bridge. */
export function followRunLog<E>(
  run: string,
  f: (msg: RunLogMsg<E>) => void,
  fail: (e: unknown) => void = () => {}
): () => void {
  let live = true;
  const on = (msg: RunLogMsg<unknown>) => {
    if (live && msg.run === run) f(msg as RunLogMsg<E>);
  };
  runLogSubs.add(on);
  invoke<E[] | null>('run_log', { run })
    .then((entries) => live && f({ run, entries }))
    .catch((e) => live && fail(e));
  return () => {
    live = false;
    runLogSubs.delete(on);
    invoke('run_unfollow', { run }).catch(() => {});
  };
}

/** How this Mac is doing (`machine.status`), kept current by its event; null
 *  until the core has said, or where it cannot. Not in the snapshot, so it is
 *  read once per connection and then followed. */
export function useMachine(): MachineStatus | null {
  const core = useCoreState();
  const session = core.state === 'connected' ? core.session : null;
  const [status, setStatus] = useState<MachineStatus | null>(null);
  // An event newer than the read wins over the read's answer.
  const heard = useRef(false);
  useEffect(() => {
    heard.current = false;
    setStatus(null);
    if (session === null) return;
    let live = true;
    call('machine.status', {})
      .then((s) => live && !heard.current && setStatus(s))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [session]);
  useCoreEvent(['machine.status'], (e) => {
    heard.current = true;
    setStatus(e.params as unknown as MachineStatus);
  });
  return status;
}
