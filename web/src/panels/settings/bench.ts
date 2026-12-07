// Settings' interactions to time: the theme toggle, which re-themes the whole
// window. The rest are core calls, whose time is the core's.
import type { BenchAction } from '@/shell/bench';

const themeItem = (n: number) =>
  document.querySelector<HTMLElement>(`#settings-appearance [aria-label="Theme"] button:nth-child(${n})`);

export const actions: BenchAction[] = [
  { name: 'theme dark', run: () => themeItem(3)?.click() },
  { name: 'theme light', run: () => themeItem(2)?.click() },
];
