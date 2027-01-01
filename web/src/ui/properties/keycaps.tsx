// The keycap kit: how a shortcut is printed and matched, one place for every
// menu, tooltip and hint. A shortcut is a string of keys separated by spaces:
// `S` is one key, `⇧ D` is Shift+D, `G I` (no modifier) is a sequence.
import type { ReactNode } from 'react';

import { onWindows } from '@/lib/platform';

import { Kbd } from '../kbd';
import { splitKeycaps } from '../lib/keycaps';
import { cn } from '../lib/utils';

/** Linear's single keys for editing a focused issue's properties. U5 binds
 * them; the menus here only print them, so the two stay in step. */
export const PROPERTY_KEYS = {
  status: 'S',
  priority: 'P',
  assignee: 'A',
  assignToMe: 'I',
  labels: 'L',
  estimate: '⇧ E',
  dueDate: '⇧ D',
  project: '⇧ P',
  milestone: '⇧ M',
  cycle: '⇧ C',
} as const;

export type PropertyKey = keyof typeof PROPERTY_KEYS;

const MODIFIERS: Record<string, 'metaKey' | 'shiftKey' | 'altKey' | 'ctrlKey'> = {
  '⌘': onWindows ? 'ctrlKey' : 'metaKey',
  '⇧': 'shiftKey',
  '⌥': 'altKey',
  '⌃': 'ctrlKey',
};

/** The keycaps of a shortcut, each in a `Kbd`. */
export function Keycaps({ keys, className }: { keys: string; className?: string }) {
  return (
    <span data-slot="keycaps" className={cn('inline-flex shrink-0 items-center gap-0.5', className)}>
      {splitKeycaps(keys).map((k, i) => (
        <Kbd key={`${k}-${i}`} className="min-w-4 px-1 text-[10px] leading-[15px]">
          {onWindows && k === '⌘' ? 'Ctrl' : k}
        </Kbd>
      ))}
    </span>
  );
}

/** A label with its shortcut on the right: a tooltip's or a menu row's text. */
export function KeyHint({ children, keys, className }: { children: ReactNode; keys?: string; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <span>{children}</span>
      {keys && <Keycaps keys={keys} />}
    </span>
  );
}

/** Whether a key event is this single chord (`S`, `⇧ D`, `⌘ ⏎`). Modifiers
 * must match exactly, so `S` doesn't fire on ⌘S. Sequences (`G I`) are
 * the keyboard layer's (U5), not this. */
export function matchesKeys(e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'shiftKey' | 'altKey' | 'ctrlKey'>, keys: string) {
  const caps = splitKeycaps(keys);
  const want = { metaKey: false, shiftKey: false, altKey: false, ctrlKey: false };
  let key = '';
  for (const c of caps) {
    if (MODIFIERS[c]) want[MODIFIERS[c]] = true;
    else key = c;
  }
  if (!key) return false;
  for (const m of Object.keys(want) as (keyof typeof want)[]) if (e[m] !== want[m]) return false;
  const named: Record<string, string> = { '⏎': 'Enter', '⎋': 'Escape', '⌫': 'Backspace', '␣': ' ' };
  return (named[key] ?? key).toLowerCase() === e.key.toLowerCase();
}
