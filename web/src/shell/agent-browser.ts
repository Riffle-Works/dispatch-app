// The page's part of an agent's browser: the host serves the agent
// (src-tauri/src/browser_act.rs) in the agent's side of its session's Browser
// pane, and says so here before the first page opens, so the pane joins the
// person's dock and what an agent does there is never out of sight.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

import { inTauri, onCoreEvent } from '@/core/store';
import { agentWebviewId, webviewId } from '@/panels/session/browser';
import { presentOnce, presentPane } from '@/panels/session/dock-store';

/** Closes a session's pages, the person's and the agent's. */
export function closeBrowser(session: string) {
  for (const id of [webviewId(session), agentWebviewId(session)]) void invoke('browser_close', { id }).catch(() => {});
}

export function startAgentPanes() {
  if (!inTauri) return;
  void listen<{ session: string }>('browser://driven', (e) => presentPane(e.payload.session, 'browser'));
  // What an agent tells you of its work is beside its terminal, too.
  onCoreEvent(['session.planChanged', 'session.fileShared'], (e) => {
    presentOnce(e.params.session as string, 'progress');
  });
}
