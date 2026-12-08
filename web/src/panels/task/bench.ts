// The task page's interactions, timed by `DISPATCH_BENCH=interact`. The page
// is not in the sidebar, so the first action opens it from a Board row.
import type { BenchAction } from '@/shell/bench';
import { show } from '@/shell/nav';

const q = (sel: string) => document.querySelector<HTMLElement>(sel);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const actions: BenchAction[] = [
  {
    name: 'open from a board row',
    before: async () => {
      show('board');
      await sleep(300);
    },
    run: () => {
      const id = q('[data-bench-scroll] [data-slot="list-row-id"]')?.textContent;
      if (id) show('task', { id });
    },
  },
  { name: 'open status menu', run: () => q('aside[aria-label="Properties"] [aria-label="Status"]')?.click() },
  {
    name: 'close status menu',
    run: () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
  },
  {
    name: 'type a comment',
    run: () => {
      const el = q('textarea[aria-label="Comment on the task"]') as HTMLTextAreaElement | null;
      if (!el) return;
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      set.call(el, el.value.length > 40 ? '' : `${el.value}x`);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },
  },
];
