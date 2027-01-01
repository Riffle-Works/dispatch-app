// Customize's shared state: the app folder, the panel files in it, and what
// changed while the window is open (the GPUI host's `files()` and
// `changes()`). Shared by the five customize panels; nothing outside them
// imports it. It starts listening the first time one of them loads (the shell
// preloads every panel after start), so Live sees changes made before it is
// opened.
//
// Every change is checked the way the window loads it: a panel file is
// compiled (sucrase, as `shell/file-panels.tsx` does), so "Not loading" and
// its reason show before anyone opens the panel. Undo puts the file back as it
// was (`file.write`), or moves an added file aside; settings go back key by key.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useSyncExternalStore } from 'react';

import { call, inTauri } from '@/core/store';
import { setPanelArgs, show } from '@/shell/nav';
import { panels as shipped } from '@/shell/registry';

export type FileState = 'loaded' | 'failed' | 'gone';
export type PanelFile = { name: string; stamp: string; path: string | null };

/** One panel in the folder or shipped, as Files lists it. */
export type PanelInfo = {
  name: string;
  title: string;
  shipped: boolean;
  /** The person's file, if they have one. */
  path: string | null;
  state: FileState | null;
  error: string | null;
};

export type Change = {
  n: number;
  atMs: number;
  kind: 'panel' | 'settings';
  /** The panel's name, or the settings keys that changed. */
  name: string;
  state: FileState | 'saved';
  error: string | null;
  path: string | null;
  /** The file's text before this change (null: it did not exist). */
  before: string | null;
  /** For settings: each changed key and its value before. */
  keys?: { path: string; before: unknown; after: unknown }[];
  undone: boolean;
};

type Area = {
  /** `<app folder>/panels`, and the app folder itself. */
  dir: string | null;
  home: string | null;
  files: PanelFile[];
  status: Record<string, { state: FileState; error: string | null }>;
  changes: Change[];
  settings: Record<string, unknown> | null;
  settingsError: string | null;
  settingsFile: string | null;
};

let area: Area = {
  dir: null,
  home: null,
  files: [],
  status: {},
  changes: [],
  settings: null,
  settingsError: null,
  settingsFile: null,
};
const subs = new Set<() => void>();
const set = (next: Partial<Area>) => {
  area = { ...area, ...next };
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));

export function useArea<T>(pick: (a: Area) => T): T {
  return useSyncExternalStore(subscribe, () => pick(area));
}

/** The app folder as the person reads it: `~/…`. */
export const tilde = (p: string | null) => (p ?? '').replace(/^\/(Users|home)\/[^/]+/, '~');

/** A path inside the app folder, relative to it: `panels/clock/panel.tsx`. */
export const inFolder = (p: string | null) =>
  p && area.home && (p.startsWith(`${area.home}/`) || p.startsWith(`${area.home}\\`)) ? p.slice(area.home.length + 1) : tilde(p);

// --- Reading the folder -----------------------------------------------------

const sources = new Map<string, string>(); // each panel file's last known text

async function source(name: string): Promise<string | null> {
  try {
    return await invoke<string>('panel_source', { name });
  } catch {
    return null;
  }
}

/** Whether a panel file compiles, as the window would load it. */
async function check(text: string): Promise<{ state: FileState; error: string | null }> {
  try {
    const { compile } = await import('@/shell/file-panels');
    await compile(text);
    return { state: 'loaded', error: null };
  } catch (e) {
    return { state: 'failed', error: e instanceof Error ? e.message : String(e) };
  }
}

let n = 0;

async function readFiles(changed: string[] | null) {
  const r = await invoke<{ dir: string; files: PanelFile[] }>('panel_files');
  const home = r.dir.replace(/\/panels\/?$/, '');
  const names = changed ?? r.files.map((f) => f.name);
  const status = { ...area.status };
  const added: Change[] = [];
  for (const name of names) {
    const file = r.files.find((f) => f.name === name);
    const before = sources.get(name) ?? null;
    const text = file ? await source(name) : null;
    if (text === null) {
      sources.delete(name);
      delete status[name];
    } else {
      sources.set(name, text);
      status[name] = await check(text);
    }
    if (changed === null) continue; // the first read is not a change
    if (text === before) continue;
    added.push({
      n: ++n,
      atMs: Date.now(),
      kind: 'panel',
      name,
      state: text === null ? 'gone' : status[name].state,
      error: text === null ? null : status[name].error,
      path: file?.path ?? `${r.dir}/${name}/panel.tsx`,
      before,
      undone: false,
    });
  }
  set({
    dir: r.dir,
    home,
    files: r.files,
    status,
    changes: added.length ? [...added.reverse(), ...area.changes] : area.changes,
  });
}

/** Leaf paths of a settings object: `{a: {b: 1}}` → `a.b`. */
function leaves(v: unknown, at = '', out = new Map<string, unknown>()) {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    for (const [k, x] of Object.entries(v)) leaves(x, at ? `${at}.${k}` : k, out);
  } else if (at) out.set(at, v);
  return out;
}

function takeSettings(next: Record<string, unknown>, error: string | null, file: string | null) {
  const prev = area.settings;
  if (prev) {
    const a = leaves(prev);
    const b = leaves(next);
    const keys = [...new Set([...a.keys(), ...b.keys()])]
      .filter((k) => JSON.stringify(a.get(k)) !== JSON.stringify(b.get(k)))
      .map((k) => ({ path: k, before: a.get(k), after: b.get(k) }));
    if (keys.length) {
      const change: Change = {
        n: ++n,
        atMs: Date.now(),
        kind: 'settings',
        name: keys.map((k) => k.path).join(', '),
        state: error ? 'failed' : 'loaded',
        error,
        path: file,
        before: null,
        keys,
        undone: false,
      };
      set({ changes: [change, ...area.changes] });
    }
  }
  set({ settings: next, settingsError: error, settingsFile: file ?? area.settingsFile });
}

let started = false;
function start() {
  if (started || !inTauri) return;
  started = true;
  void readFiles(null).catch(() => {});
  void invoke<{ settings: Record<string, unknown>; error: string | null; file: string }>('settings_get')
    .then((r) => takeSettings(r.settings, r.error, r.file))
    .catch(() => {});
  void listen<{ changed: string[] }>(
    'panels://changed',
    (e) => void readFiles(e.payload.changed).catch(() => {})
  );
  void listen<Record<string, unknown>>('settings://changed', (e) => takeSettings(e.payload, null, null));
}
start();

// --- What a panel is --------------------------------------------------------

/** Every panel: the shipped ones and the person's files, theirs first. */
export function panelList(a: Pick<Area, 'files' | 'status'>): PanelInfo[] {
  const byName = new Map(a.files.map((f) => [f.name, f]));
  const out: PanelInfo[] = shipped.map((p) => ({
    name: p.name,
    title: p.title,
    shipped: true,
    path: byName.get(p.name)?.path ?? null,
    state: a.status[p.name]?.state ?? null,
    error: a.status[p.name]?.error ?? null,
  }));
  for (const f of a.files) {
    if (shipped.some((p) => p.name === f.name)) continue;
    out.push({
      name: f.name,
      title: f.name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()),
      shipped: false,
      path: f.path,
      state: a.status[f.name]?.state ?? null,
      error: a.status[f.name]?.error ?? null,
    });
  }
  return out.sort((x, y) => Number(!!y.path) - Number(!!x.path));
}

/** The line of an error worth reading first. */
export const firstLine = (e: string) =>
  e
    .split('\n')
    .find((l) => l.trim() && !/^(Load|Render) failed/.test(l))
    ?.trim() ?? e;

// --- Doing things -----------------------------------------------------------

export type Agent = 'claude' | 'codex';
export const AGENTS: { id: Agent; label: string }[] = [
  { id: 'claude', label: 'Claude' },
  { id: 'codex', label: 'Codex' },
];
/** The agent picked here and in the Overseer. */
export function agentName(): Agent {
  try {
    return localStorage.getItem('overseer.agent') === 'codex' ? 'codex' : 'claude';
  } catch {
    return 'claude';
  }
}
export function setAgent(a: Agent) {
  try {
    localStorage.setItem('overseer.agent', a);
  } catch {}
}

/** The names `startAgent` gives its terminals end so. */
export const OURS = /-changes-the-app$/;

/** Starts the agent in the app folder with these words, in a terminal the
 *  core holds (the GPUI host's `app.customize`), and shows it in Customize. */
export async function startAgent(prompt: string, agent: Agent = agentName()) {
  const t = await call('terminal.run', {
    argv: [agent, prompt],
    cwd: area.home ?? undefined,
    name: `${agent}-changes-the-app`,
  } as never);
  show('customize', { terminal: (t as { id: string }).id });
}

/** Opens Customize with words in its box: "Ask the agent". */
/** Puts words in the agent's box: Customize inside Settings. */
export function ask(draft: string) {
  setPanelArgs('customize', { draft });
  show('settings', { section: 'customize' });
}

/** Moves the person's copy of a panel aside (`panels/.aside/`, which the
 *  window never loads), so the shipped one shows again. */
export async function moveAside(name: string) {
  if (!area.dir) return;
  const to = `${area.dir}/.aside/${name}-${Date.now()}`;
  await call('terminal.run', {
    argv: ['sh', '-c', 'mkdir -p "$(dirname "$2")" && mv "$1" "$2"', 'aside', `${area.dir}/${name}`, to],
    name: 'customize-back-to-shipped',
  } as never);
}

/** Undoes one change: the file back as it was, or the settings keys back. */
export async function undo(c: Change) {
  if (c.kind === 'settings') {
    for (const k of c.keys ?? []) {
      if (k.before !== undefined) await invoke('settings_set', { path: k.path, value: k.before });
    }
  } else if (c.before === null) {
    await moveAside(c.name);
  } else if (c.path) {
    await call('file.write', { path: c.path, text: c.before });
  }
  set({ changes: area.changes.map((x) => (x.n === c.n ? { ...x, undone: true } : x)) });
}

/** For screenshots and the bench: a change as if a file had been saved. */
export const _area = () => area;
