import type { BenchAction } from '@/shell/bench';

export const actions: BenchAction[] = [
  { name: 'scroll issues', run: () => document.querySelector<HTMLElement>('[role="table"][aria-label="Issues"]')?.scrollBy(0, 2000) },
];
