// Light, dark, or the system's. Saved per viewer; `?theme=dark` wins (screenshots).
import { useSyncExternalStore } from 'react';

export type ThemeChoice = 'system' | 'light' | 'dark';
const KEY = 'dispatch.theme';
const media = window.matchMedia('(prefers-color-scheme: dark)');
const subs = new Set<() => void>();

function stored(): ThemeChoice {
  const forced = new URLSearchParams(location.search).get('theme');
  if (forced === 'light' || forced === 'dark') return forced;
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'light' || v === 'dark') return v;
  } catch {}
  return 'system';
}

let choice: ThemeChoice = stored();

export function applyTheme() {
  const dark = choice === 'dark' || (choice === 'system' && media.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  subs.forEach((f) => f());
}
media.addEventListener('change', applyTheme);

export function setTheme(next: ThemeChoice) {
  choice = next;
  try {
    localStorage.setItem(KEY, next);
  } catch {}
  applyTheme();
}

export const useTheme = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => choice
  );
