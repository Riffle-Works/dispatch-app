// Run 10 times after Threads is shown: open a thread, then another.
import type { BenchAction } from '@/shell/bench';

const rows = () => document.querySelectorAll<HTMLElement>('[data-thread]');

export const actions: BenchAction[] = [
  { name: 'open first thread', run: () => rows()[0]?.click() },
  { name: 'open second thread', run: () => (rows()[1] ?? rows()[0])?.click() },
];
