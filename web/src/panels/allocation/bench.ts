// Interactions to time (`DISPATCH_BENCH=interact`): asking to allocate and
// taking it back. Nothing is applied.
import type { BenchAction } from '@/shell/bench';

const q = (sel: string) => document.querySelector<HTMLElement>(sel);
const cancel = () => [...document.querySelectorAll<HTMLElement>('header button')].find((b) => b.textContent === 'Cancel');

export const actions: BenchAction[] = [
  { name: 'ask to allocate', run: () => q('[data-bench="allocate"]')?.click() },
  { name: 'cancel', run: () => cancel()?.click() },
];
