// The run page's interactions, timed by `DISPATCH_BENCH=interact`. The page
// is not in the sidebar: the first action opens the last run shown.
import type { BenchAction } from '@/shell/bench';
import { show } from '@/shell/nav';

const q = (sel: string) => document.querySelector<HTMLElement>(sel);
const step = () => q('[role="log"] button[aria-expanded]');

export const actions: BenchAction[] = [
  { name: 'open', run: () => show('run') },
  { name: 'open a step', run: () => step()?.click() },
  { name: 'close a step', run: () => step()?.click() },
  {
    name: 'type a message',
    run: () => {
      const el = q('textarea[aria-label="Message the run\'s agent"]') as HTMLTextAreaElement | null;
      if (!el) return;
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      set.call(el, el.value.length > 40 ? '' : `${el.value}x`);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },
  },
];
