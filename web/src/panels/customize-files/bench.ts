import type { BenchAction } from '@/shell/bench';

// Switching the filter: All, Yours, Not loading, re-deriving the list.
const filters = () => [...document.querySelectorAll<HTMLElement>('[aria-label="Show"] button')];
let i = 0;

export const actions: BenchAction[] = [
  {
    name: 'customize-files: switch filter',
    run: () => filters()[i++ % Math.max(1, filters().length)]?.click(),
  },
];
