// Run 10 times after Team is shown: open and close a session's message box.
import type { BenchAction } from '@/shell/bench';

const message = () =>
  [...document.querySelectorAll<HTMLElement>('[data-session] button')].find((b) => b.textContent === 'Message');

export const actions: BenchAction[] = [
  { name: 'toggle message box', run: () => message()?.click() },
];
