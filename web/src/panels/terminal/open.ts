// The terminal panel's state, and everything that starts, shows or closes a
// terminal, for the panel, ⌘K, scripts and a message's play button. Light on
// purpose: ⌘K imports it, so nothing here may pull in the terminal itself.
import { toast } from 'sonner';
import { useEffect, useMemo, useSyncExternalStore } from 'react';

import type { CoreMethods } from '@/core/methods.gen';
import { call, listNow, onCoreEvent, type Project, useList } from '@/core/store';
import { projectInView, show } from '@/shell/nav';

import { createCommands, type Ran } from './commands';
import { defaultProject, isShell, isYours, nextTab, type Started, tabsOf, withFresh } from './model';

type Terminal = CoreMethods['terminal.list']['result']['terminals'][number];
type Run = CoreMethods['terminal.run']['params'];

function stored<T extends object>(key: string): T {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(key) ?? '{}');
    return (v && typeof v === 'object' ? v : {}) as T;
  } catch {
    return {} as T;
  }
}
/** Keeps the newest `most` entries, on this machine only. */
function store(key: string, all: object, most = 200) {
  try {
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(Object.entries(all).slice(-most))));
  } catch {
    // Kept for this window only.
  }
}

type Panel = {
  open: boolean;
  /** The tab in front, when one was picked. */
  shown: string | null;
  started: Started;
  kept: ReadonlySet<string>;
  closed: ReadonlySet<string>;
  /** Started, and not in the core's list yet. */
  fresh: readonly Terminal[];
};
let panel: Panel = {
  open: false,
  shown: null,
  started: stored<Started>('terminal.started'),
  kept: new Set(),
  closed: new Set(),
  fresh: [],
};
const subs = new Set<() => void>();
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
const set = (next: Partial<Panel>) => {
  panel = { ...panel, ...next };
  subs.forEach((f) => f());
};
const plus = (s: ReadonlySet<string>, id: string) => new Set(s).add(id);

/** Lets go of what the core's list has by now, so one that later ends there is gone here too. */
function settle() {
  if (panel.fresh.length === 0) return;
  const has = new Set(listNow<Terminal>('terminals').map((t) => t.id));
  const fresh = panel.fresh.filter((t) => !has.has(t.id));
  if (fresh.length < panel.fresh.length) set({ fresh });
}
onCoreEvent(['terminal.'], settle);

const allNow = () => withFresh(listNow<Terminal>('terminals'), panel.fresh);
const tabsNow = () => tabsOf(allNow(), panel);

export const useTerminalPanel = () => useSyncExternalStore(subscribe, () => panel);

/** Every terminal, those just started too. */
export function useTerminals(): Terminal[] {
  const all = useList<Terminal>('terminals');
  const { fresh } = useTerminalPanel();
  useEffect(settle, [all]);
  return useMemo(() => withFresh(all, fresh), [all, fresh]);
}

/** Takes in a terminal started for the person. */
function take(t: Terminal) {
  const started = { ...panel.started, [t.id]: t.startedAtMs };
  store('terminal.started', started);
  set({ started, fresh: [...panel.fresh, t] });
}

/** Opens the panel on one of the person's terminals. A command's stays once it ends, to be read. */
function reveal(id: string) {
  const t = allNow().find((x) => x.id === id);
  const keep = t && (t.state === 'ended' || !isShell(t));
  const closed = new Set(panel.closed);
  closed.delete(id);
  set({ open: true, shown: id, closed, ...(keep ? { kept: plus(panel.kept, id) } : {}) });
}

/** Starts a program for the person and shows it in the panel. */
export async function runInPanel(params: Run, name?: string): Promise<Terminal> {
  const t = await call('terminal.run', params);
  take(t);
  if (name) renameTerminal(t.id, name);
  reveal(t.id);
  return t;
}

/** Starts the person's shell in `project`'s folder (home without one) and shows it. */
export async function newTerminal(project?: Pick<Project, 'path'>) {
  try {
    await runInPanel({ cwd: project?.path || null });
  } catch {
    toast.error('Terminal did not start');
  }
}

/** Shows a terminal where it belongs: the person's in the panel, an agent's on its session's page. */
export function openTerminal(id: string) {
  const t = allNow().find((x) => x.id === id || x.name === id);
  if (t && isYours(t, panel.started)) return reveal(t.id);
  const at = t?.id ?? id;
  const session = listNow<{ id: string; terminal?: string | null }>('sessions').find((s) => s.terminal === at);
  show('session', { session: session?.id ?? at, pane: 'terminal' });
}

export const pickTerminal = (id: string) => set({ shown: id });
export const hideTerminals = () => set({ open: false });

let starting = false;
/** Opens the panel; with nothing running, on a new shell in the project in view. */
export function showTerminals() {
  set({ open: true });
  if (starting || tabsNow().some((t) => t.state !== 'ended')) return;
  starting = true;
  void newTerminal(defaultProject(listNow<Project>('projects'), [projectInView()])).finally(() => {
    starting = false;
  });
}
export const toggleTerminals = () => (panel.open ? hideTerminals() : showTerminals());

/** `show`, for what still names the page the terminal had: a panel file, a launch option. */
export function showPage(view: string, args?: Record<string, unknown>) {
  if (view !== 'terminal') return show(view, args);
  if (typeof args?.terminal === 'string') openTerminal(args.terminal);
  else showTerminals();
}

/** Closes a tab: its program ends. The last one closes the panel. */
export async function closeTerminal(id: string) {
  const tabs = tabsNow();
  const t = tabs.find((x) => x.id === id);
  const next = nextTab(tabs.map((x) => x.id), id);
  const before = panel;
  set({
    closed: plus(panel.closed, id),
    shown: panel.shown === id || panel.shown === null ? next : panel.shown,
    open: panel.open && next !== null,
  });
  if (t?.state === 'ended') return;
  try {
    await call('terminal.kill', { terminal: id });
  } catch {
    const closed = new Set(panel.closed);
    closed.delete(id);
    set({ closed, open: before.open, shown: id });
    toast.error('Terminal did not close');
  }
}

/** The commands run from messages, by block. */
const commands = createCommands({
  call: call as (method: string, params: Record<string, unknown>) => Promise<unknown>,
  terminals: allNow,
  started: take,
  reveal,
  changed: () => {
    store('terminal.ran', commands.all());
    set({});
  },
  ran: stored<Record<string, Ran>>('terminal.ran'),
});

/** One block's command: how its last run stands, and running it. */
export function useCommand(block: string) {
  const terminals = useTerminals();
  useTerminalPanel();
  return { state: commands.state(block, terminals), last: commands.last(block), press: commands.press };
}

// The person's names for tabs, on this machine only (the core has no rename).
const KEY = 'terminal.names';
let names = stored<Record<string, string>>(KEY);

/** Names a tab; an empty name gives it back its own. */
export function renameTerminal(id: string, name: string) {
  const next = { ...names };
  if (name.trim()) next[id] = name.trim();
  else delete next[id];
  names = next;
  store(KEY, names);
  subs.forEach((f) => f());
}

export const useTerminalNames = () => useSyncExternalStore(subscribe, () => names);
