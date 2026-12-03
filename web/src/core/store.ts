// The webview's copy of what the Rust side's `model::Mirror` holds. Rust owns
// the mirror (the same crate the GPUI window uses) and pushes whole lists that
// changed; this file only stores them and lets React read them.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useSyncExternalStore } from 'react';

import type { CoreMethod, CoreMethods } from './methods.gen';

export type CoreState =
  | { state: 'looking' }
  | { state: 'starting'; bin: string }
  | { state: 'connected'; session: string; version: string; socket: string }
  | { state: 'missing'; looked: string[]; install: string }
  | { state: 'down'; error: string };

export type Task = CoreMethods['task.list']['result']['tasks'][number];
export type Project = { id: string; name?: string; path?: string; [k: string]: unknown };
export type Line = CoreMethods['overseer.conversation']['result']['lines'][number];
export type Conversation = CoreMethods['overseer.conversation']['result']['conversation'];
export type Item = CoreMethods['overseer.attention']['result']['items'][number];

export interface Overseer {
  conversation: Conversation | null;
  lines: Line[];
  items: Item[];
  willing: boolean | null;
  leads: unknown[];
  machine: string | null;
}

export interface Snapshot {
  core: CoreState;
  seq: number;
  lists: Record<string, unknown[]>;
  overseer: Overseer;
}

const empty: Snapshot = {
  core: { state: 'looking' },
  seq: 0,
  lists: {},
  overseer: { conversation: null, lines: [], items: [], willing: null, leads: [], machine: null },
};

let snap: Snapshot = empty;
const subs = new Set<() => void>();
const set = (next: Partial<Snapshot>) => {
  snap = { ...snap, ...next };
  subs.forEach((f) => f());
};

export const inTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

/** Starts listening, then reads what Rust already has. */
export async function connect() {
  if (!inTauri) return;
  await listen<CoreState>('core://state', (e) => set({ core: e.payload }));
  await listen<{ seq: number; lists: Record<string, unknown[]>; whole?: boolean }>(
    'core://lists',
    (e) =>
      set({
        seq: e.payload.seq,
        lists: e.payload.whole ? e.payload.lists : { ...snap.lists, ...e.payload.lists },
      })
  );
  await listen<Overseer>('core://overseer', (e) => set({ overseer: e.payload }));
  set(await invoke<Snapshot>('snapshot'));
}

export function useCore<T>(pick: (s: Snapshot) => T): T {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => pick(snap)
  );
}

/** A core method by name, typed from the core's schema. */
export function call<M extends CoreMethod>(
  method: M,
  params: CoreMethods[M]['params']
): Promise<CoreMethods[M]['result']> {
  return invoke('call', { method, params });
}

export const useProjects = () => useCore((s) => s.lists.projects as Project[] | undefined) ?? [];
export const useTasks = () => useCore((s) => s.lists.tasks as Task[] | undefined) ?? [];
export const useOverseer = () => useCore((s) => s.overseer);
export const useCoreState = () => useCore((s) => s.core);
