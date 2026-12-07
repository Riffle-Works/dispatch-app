// Run 10 times after Docs is shown: open a doc, then another.
import type { BenchAction } from '@/shell/bench';

const rows = () => document.querySelectorAll<HTMLElement>('[data-doc]');

export const actions: BenchAction[] = [
  { name: 'open first doc', run: () => rows()[0]?.click() },
  { name: 'open second doc', run: () => (rows()[1] ?? rows()[0])?.click() },
];
