// The page's part of an agent's browser: the host serves the agent
// (src-tauri/src/browser_act.rs) in the session's own Browser pane, and says
// so here the first time, so the pane joins the person's dock and what an
// agent does there is never out of sight.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

import { inTauri, onCoreEvent } from '@/core/store';
import { webviewId } from '@/panels/session/browser';
import { presentOnce, presentPane } from '@/panels/session/dock-store';

/** Closes a session's page, whoever opened it. */
export function closeBrowser(session: string) {
  void invoke('browser_close', { id: webviewId(session) }).catch(() => {});
}

export function startAgentPanes() {
  if (!inTauri) return;
  void listen<{ session: string }>('browser://driven', (e) => presentPane(e.payload.session, 'browser'));
  // What an agent tells you of its work is beside its terminal, too.
  onCoreEvent(['session.planChanged', 'session.fileShared'], (e) => {
    presentOnce(e.params.session as string, 'progress');
  });
}
