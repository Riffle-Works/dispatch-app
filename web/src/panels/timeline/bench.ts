// Interactions to time (`DISPATCH_BENCH=interact`): scrolling the axis to the
// end and back to today.
import type { BenchAction } from '@/shell/bench';

const q = (sel: string) => document.querySelector<HTMLElement>(sel);

export const actions: BenchAction[] = [
  { name: 'scroll to end', run: () => q('[data-bench="timeline-axis"]')?.scrollTo({ left: 1e6 }) },
  { name: 'back to today', run: () => q('[data-bench="today"]')?.click() },
];
