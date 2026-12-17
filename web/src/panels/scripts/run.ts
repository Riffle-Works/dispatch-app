// A project's scripts, read once per project and shared by the panel and ⌘K;
// running one; the person's pins. Light on purpose: ⌘K imports it.
import { toast } from 'sonner';
import { useEffect, useSyncExternalStore } from 'react';

import { call } from '@/core/store';
import type { CoreMethods } from '@/core/methods.gen';
import { renameTerminal } from '@/panels/terminal/open';
import { show } from '@/shell/nav';

import { pinState, runningIn, setPin } from './model';

export type Scripts = CoreMethods['project.scripts']['result'];
export type Script = Scripts['scripts'][number];
type Terminal = CoreMethods['terminal.list']['result']['terminals'][number];

const subs = new Set<() => void>();
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));
const changed = () => subs.forEach((f) => f());

// The last answer per project, kept while the next one comes.
let read: Record<string, Scripts | { error: string }> = {};

/** Reads `project`'s scripts again. */
export async function refreshScripts(project: string) {
  try {
    const r = await call('project.scripts', { project });
    read = { ...read, [project]: r };
  } catch (e) {
    read = { ...read, [project]: { error: e instanceof Error ? e.message : String(e) } };
  }
  changed();
}

/** `project`'s scripts, read on first use and again each time a view asking for them mounts. */
export function useScripts(project: string | null | undefined) {
  useEffect(() => {
    if (project) void refreshScripts(project);
  }, [project]);
  return useSyncExternalStore(subscribe, () => (project ? read[project] : undefined));
}

/** Shows the terminal running `s`, else starts it in a new one named after it. */
export async function runScript(s: Script, terminals: Terminal[]) {
  const running = runningIn(s, terminals);
  if (running) {
    show('terminal', { terminal: running.id });
    return;
  }
  try {
    const t = await call('terminal.run', { command: s.command, cwd: s.cwd });
    renameTerminal(t.id, s.name);
    show('terminal', { terminal: t.id });
  } catch {
    toast.error(`${s.name} did not start`);
  }
}

// Pinned scripts, on this machine.
const KEY = 'scripts.pinned';
let pins: string[] = (() => {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
})();

function savePins(next: string[]) {
  pins = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(pins));
  } catch {
    // Kept for this window only.
  }
  changed();
}

/** Pins `s` as it is now, or unpins it (with whatever command it was pinned). */
export const togglePin = (s: Script) => savePins(setPin(pins, s, pinState(s, pins) === null));

/** Runs a pinned script whose command changed, once Run in its confirm (`ConfirmRun`) was clicked;
 *  the pin then holds the new command. */
export function runChanged(s: Script, terminals: Terminal[]) {
  savePins(setPin(pins, s, true));
  return runScript(s, terminals);
}

export const useScriptPins = () => useSyncExternalStore(subscribe, () => pins);
