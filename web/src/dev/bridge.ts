// Dev only: lets `vite dev` run in a plain browser (Playwright, the cloud)
// against `web/dev-bridge`, which serves the Tauri host's commands and events
// over HTTP. Set VITE_DISPATCH_BRIDGE=http://127.0.0.1:5180 to turn it on.
// It installs Tauri's own `mockIPC`, so `invoke` and `listen` work unchanged
// and no view knows the difference. Imported first in main.tsx: store.ts reads
// `__TAURI_INTERNALS__` when it loads.
//
// URL options for screenshots: ?view=board|overseer|mod:<name> (App reads it),
// ?theme=light|dark, ?board=<project>:<list|columns>.
import { emit } from '@tauri-apps/api/event';
import { mockIPC } from '@tauri-apps/api/mocks';

const url = import.meta.env.DEV ? (import.meta.env.VITE_DISPATCH_BRIDGE as string | undefined) : undefined;

if (url && !('__TAURI_INTERNALS__' in window)) {
  const query = new URLSearchParams(location.search);
  // `?view=` already opens the Board before launch_options answers, so the
  // board's own settings go in now, before the first render reads them.
  const board = query.get('board');
  if (board) {
    const [project, mode] = board.split(':');
    localStorage.setItem('board.project', project);
    if (mode) localStorage.setItem('board.mode', mode);
  }
  mockIPC(
    async (cmd, args) => {
      const r = await fetch(`${url}/invoke/${cmd}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(args ?? {}),
      });
      const out = await r.json();
      if (!r.ok) throw out;
      if (cmd === 'launch_options') {
        for (const k of ['view', 'theme', 'board', 'bench']) if (query.has(k)) out[k] = query.get(k);
      }
      return out;
    },
    { shouldMockEvents: true }
  );
  const events = new EventSource(`${url}/events`);
  events.onmessage = (m) => {
    const { event, payload } = JSON.parse(m.data) as { event: string; payload: unknown };
    void emit(event, payload);
  };
}
