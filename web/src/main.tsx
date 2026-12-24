// First: in a plain browser it stands in for Tauri (dev only, see the file).
import './dev/bridge';
import '@fontsource-variable/inter';
import '@fontsource/jetbrains-mono/400.css';
import './styles/tailwind.css';
import './styles/tokens.css';
import './styles/markdown.css';
import './styles/global.css';

import { invoke } from '@tauri-apps/api/core';
import { createRoot } from 'react-dom/client';

import { connect, inTauri } from './core/store';
import { routeLinks } from './lib/outside';
import { initialView } from './shell/nav';
import { openOutside } from './shell/outside';
import { startAgentPanes } from './shell/agent-browser';
import { panel, panels } from './shell/registry';
import { Shell } from './shell/Shell';
import { startInvites } from './shell/invite';
import { startPins } from './shell/pins';
import { startTheme } from './shell/theme';

// The setup coach's own window (src/onboarding/Coach.tsx) is this page too,
// at #coach: no core, no shell.
const coach = location.hash === '#coach';

// The start-up timeline (printed with DISPATCH_TIMING): script, snapshot, interactive.
const mark = (what: string) => inTauri && !coach && void invoke('ready', { what });
mark('script');
startTheme();
if (coach) {
  void import('./onboarding/Coach').then(({ default: Coach }) =>
    createRoot(document.getElementById('root')!).render(<Coach />)
  );
} else {
  start();
}

function start() {
  startPins();
  // Every link to another site opens in the browser, not in this webview.
  routeLinks(document, openOutside);
  // The first view's chunks start loading now, beside the snapshot, instead of
  // one by one when React first meets them.
  const first = panel(initialView()) ?? panel('overseer');
  if (first) {
    void first.preload();
    if (first.sides) panels.filter((p) => p.place !== 'main').forEach((p) => void p.preload());
  }
  // Listen first, then render: the first frame already has the snapshot.
  void connect().then(() => {
    mark('snapshot');
    createRoot(document.getElementById('root')!).render(<Shell />);
    startInvites();
    startAgentPanes();
  });
}
