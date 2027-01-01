import type { BenchAction } from '@/shell/bench';

import { showTerminals } from './open';

const tabs = () => [...document.querySelectorAll<HTMLElement>('[data-terminal-tab]')];
let i = 0;

export const actions: BenchAction[] = [
  // Switching tabs: detach one terminal, attach the next, first screen drawn.
  { name: 'switch tab', before: showTerminals, run: () => tabs()[i++ % Math.max(1, tabs().length)]?.click() },
];
