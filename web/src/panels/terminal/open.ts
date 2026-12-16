// Starting and closing terminals, shared by the panel and ⌘K. Light on
// purpose: ⌘K imports it, so nothing here may pull in xterm.
import { toast } from 'sonner';
import { useSyncExternalStore } from 'react';

import { call, type Project } from '@/core/store';
import { show } from '@/shell/nav';

/** Starts the person's shell in `project`'s folder (home without one) and shows it. */
export async function newTerminal(project?: Pick<Project, 'path'>) {
  try {
    const t = await call('terminal.run', { cwd: project?.path || null });
    show('terminal', { terminal: t.id });
  } catch {
    toast.error('Terminal did not start');
  }
}

/** Ends a terminal's program. */
export async function closeTerminal(id: string) {
  try {
    await call('terminal.kill', { terminal: id });
  } catch {
    toast.error('Terminal did not close');
  }
}

// The person's names for tabs, on this machine only (the core has no rename).
const KEY = 'terminal.names';
let names: Record<string, string> = (() => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>;
  } catch {
    return {};
  }
})();
const subs = new Set<() => void>();

/** Names a tab; an empty name gives it back its own. */
export function renameTerminal(id: string, name: string) {
  const next = { ...names };
  if (name.trim()) next[id] = name.trim();
  else delete next[id];
  names = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(names));
  } catch {
    // Kept for this window only.
  }
  subs.forEach((f) => f());
}

export const useTerminalNames = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => names
  );
