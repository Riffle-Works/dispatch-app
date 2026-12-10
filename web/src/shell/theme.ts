// Light, dark, or the system's: `appearance` in the person's settings.json
// (read and written through app-core on the Rust side). Until settings load,
// the last choice cached in localStorage is used, so the first frame is right.
// `density` works the same way: `comfortable` widens Tailwind's spacing unit.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useSyncExternalStore } from 'react';

import { inTauri } from '@/core/store';

export type Appearance = 'system' | 'light' | 'dark';
export type Density = 'compact' | 'comfortable';
const CACHE = 'dispatch.appearance';
const DENSITY_CACHE = 'dispatch.density';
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
let density: Density = (() => {
  try {
    return localStorage.getItem(DENSITY_CACHE) === 'comfortable' ? 'comfortable' : 'compact';
  } catch {
    return 'compact';
  }
})();

function apply() {
  const want = forced ?? choice;
  const dark = want === 'dark' || (want === 'system' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  document.documentElement.dataset.density = density;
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

function takeDensity(v: unknown) {
  if (v !== 'compact' && v !== 'comfortable') return;
  density = v;
  try {
    localStorage.setItem(DENSITY_CACHE, v);
  } catch {}
  apply();
}

/** Applies the cached choice now, then the settings' once read. */
export function startTheme() {
  apply();
  if (!inTauri) return;
  type Look = { appearance?: unknown; density?: unknown };
  void invoke<{ settings: Look }>('settings_get').then((r) => {
    take(r.settings.appearance);
    takeDensity(r.settings.density);
  });
  void listen<Look>('settings://changed', (e) => {
    take(e.payload.appearance);
    takeDensity(e.payload.density);
  });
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

export function setDensity(next: Density) {
  takeDensity(next);
  if (inTauri) void invoke('settings_set', { path: 'density', value: next });
}

export const useDensity = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => density
  );

export const useAppearance = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => choice
  );
