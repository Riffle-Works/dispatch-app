// Light, dark, or the system's: `appearance` in the person's settings.json
// (read and written through app-core on the Rust side). Until settings load,
// the last choice cached in localStorage is used, so the first frame is right.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useSyncExternalStore } from 'react';

import { inTauri } from '@/core/store';

export type Appearance = 'system' | 'light' | 'dark';
const CACHE = 'dispatch.appearance';
const media = window.matchMedia('(prefers-color-scheme: dark)');
const subs = new Set<() => void>();

const valid = (v: unknown): v is Appearance => v === 'system' || v === 'light' || v === 'dark';

let choice: Appearance = (() => {
  try {
    const v = localStorage.getItem(CACHE);
    return valid(v) ? v : 'system';
  } catch {
    return 'system';
  }
})();
let forced: 'light' | 'dark' | null = null;

function apply() {
  const want = forced ?? choice;
  const dark = want === 'dark' || (want === 'system' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  subs.forEach((f) => f());
}
media.addEventListener('change', apply);

function take(v: unknown) {
  if (!valid(v)) return;
  choice = v;
  try {
    localStorage.setItem(CACHE, v);
  } catch {}
  apply();
}

/** Applies the cached choice now, then the settings' once read. */
export function startTheme() {
  apply();
  if (!inTauri) return;
  void invoke<{ settings: { appearance?: unknown } }>('settings_get').then((r) =>
    take(r.settings.appearance)
  );
  void listen<{ appearance?: unknown }>('settings://changed', (e) => take(e.payload.appearance));
}

/** For screenshots: wins over the setting for this launch only. */
export function forceTheme(t: 'light' | 'dark') {
  forced = t;
  apply();
}

export function setAppearance(next: Appearance) {
  forced = null;
  take(next);
  if (inTauri) void invoke('settings_set', { path: 'appearance', value: next });
}

export const useAppearance = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => choice
  );
