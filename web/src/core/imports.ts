// Claude Code sessions brought into Dispatch (`chat.imported`). Not in the
// snapshot: read once the core is there, and again when they change.
import { toast } from 'sonner';
import { useEffect, useMemo, useSyncExternalStore } from 'react';

import type { CoreMethods } from '@/core/methods.gen';
import { call, onCoreEvent, useCoreState, useList } from '@/core/store';
import { openTerminal } from '@/panels/terminal/open';

export type Imported = CoreMethods['chat.imported']['result']['chats'][number];

const none: Imported[] = [];
let list = none;
let asking = false;
let again = false;
const subs = new Set<() => void>();

async function read() {
  if (asking) {
    again = true;
    return;
  }
  asking = true;
  do {
    again = false;
    try {
      list = (await call('chat.imported', {})).chats;
      subs.forEach((f) => f());
    } catch {
      // An older core has none.
    }
  } while (again);
  asking = false;
}

let stop: (() => void) | null = null;
function subscribe(f: () => void) {
  subs.add(f);
  // A terminal that ends leaves more said in its chat; so may a window left for another app.
  const onFocus = () => void read();
  if (subs.size === 1) {
    const off = onCoreEvent(['chat.importsChanged', 'terminal.ended', 'session.started'], () => void read());
    window.addEventListener('focus', onFocus);
    stop = () => {
      off();
      window.removeEventListener('focus', onFocus);
    };
  }
  return () => {
    subs.delete(f);
    if (subs.size === 0) stop?.();
  };
}

/** The imported sessions, latest first. `session` is the live one each is
 *  open as now, going by the lists the window already follows. */
export function useImports(): Imported[] {
  const core = useCoreState();
  const session = core.state === 'connected' ? core.session : null;
  useEffect(() => {
    if (session !== null) void read();
  }, [session]);
  const all = useSyncExternalStore(subscribe, () => list);
  const sessions = useList<{ id: string; state?: string | null }>('sessions');
  return useMemo(() => {
    const live = new Set(sessions.filter((s) => s.state !== 'ended').map((s) => s.id));
    return all.map((c) => (c.session && !live.has(c.session) ? { ...c, session: undefined, terminal: undefined } : c));
  }, [all, sessions]);
}

/** Carries a session on in a terminal, or shows the one it is open in. */
export async function carryOn(chat: string, fork = false) {
  try {
    const r = await call('chat.continue', { chat, fork });
    if (r.terminal) openTerminal(r.terminal);
    else
      toast('Open in another app', {
        action: { label: 'Continue a copy', onClick: () => void carryOn(chat, true) },
      });
  } catch (e) {
    toast.error(String(e));
  }
}
