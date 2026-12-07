// Interactions to time (`DISPATCH_BENCH=interact`): folding a milestone and
// unfolding it again.
import type { BenchAction } from '@/shell/bench';

const toggle = () => document.querySelector<HTMLElement>('[data-slot="group-header"] button[aria-expanded]')!.click();

export const actions: BenchAction[] = [
  { name: 'collapse milestone', run: toggle },
  { name: 'expand milestone', run: toggle },
];
