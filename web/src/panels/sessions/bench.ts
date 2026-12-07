import type { BenchAction } from '@/shell/bench';

const q = <T extends HTMLElement>(s: string) => document.querySelector<T>(s);
const typeInto = (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
let on = false;

export const actions: BenchAction[] = [
  { name: 'sessions: toggle a group', run: () => q('[data-group="waiting"]')?.click() },
  {
    name: 'sessions: type in filter',
    run: () => typeInto(q<HTMLInputElement>('[data-bench="sessions-filter"]')!, (on = !on) ? 'agent' : ''),
  },
];
