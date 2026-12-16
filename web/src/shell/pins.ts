// The sidebar's pinned panels, in order: `sidebar.pinned` in the person's
// settings.json (cached in localStorage so the first frame is right, as the
// theme is). Unset means the panels whose meta pins them (`nav.section: 'main'`).
// ⌘1… open the pins in this order.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useSyncExternalStore } from 'react';

import { inTauri } from '@/core/store';
import { mainPanels, pinnable } from '@/shell/registry';

const CACHE = 'dispatch.sidebar.pinned';
const subs = new Set<() => void>();
const defaults = mainPanels.filter((p) => p.nav?.section === 'main').map((p) => p.name);

const valid = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

let chosen: string[] | null = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(CACHE) ?? 'null');
    return valid(v) ? v : null;
  } catch {
    return null;
  }
})();

// Names of panels that may be pinned, in pin order (a pin of a panel since removed is skipped).
let pins: string[] = resolve();
function resolve() {
  return (chosen ?? defaults).filter((n) => pinnable.some((p) => p.name === n));
}

function take(v: unknown) {
  chosen = valid(v) ? v : null;
  try {
    if (chosen) localStorage.setItem(CACHE, JSON.stringify(chosen));
    else localStorage.removeItem(CACHE);
  } catch {}
  pins = resolve();
  subs.forEach((f) => f());
}

/** Reads the saved pins, and follows edits to settings.json. */
export function startPins() {
  if (!inTauri) return;
  type Sidebar = { sidebar?: { pinned?: unknown } };
  void invoke<{ settings: Sidebar }>('settings_get').then((r) => take(r.settings.sidebar?.pinned));
  void listen<Sidebar>('settings://changed', (e) => take(e.payload.sidebar?.pinned));
}

function save(next: string[]) {
  take(next);
  if (inTauri) void invoke('settings_set', { path: 'sidebar.pinned', value: next });
}

export const getPins = () => pins;
export const usePins = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => pins
  );

export const pin = (name: string) => !pins.includes(name) && save([...pins, name]);
export const unpin = (name: string) => save(pins.filter((n) => n !== name));
/** Moves a pin one place up (-1) or down (+1). */
export function movePin(name: string, by: -1 | 1) {
  const i = pins.indexOf(name);
  const j = i + by;
  if (i < 0 || j < 0 || j >= pins.length) return;
  const next = [...pins];
  [next[i], next[j]] = [next[j], next[i]];
  save(next);
}
/** Back to the shipped pins. */
export const resetPins = () => save(defaults);
