// Dev only, never in the app's bundle: every place that says a run or the
// Overseer is out of usage, against a fake core, for screenshots.
// `pnpm dev`, then open
// http://localhost:5179/src/components/usage-gallery/index.html?scene=overseer&theme=dark
// (scenes: overseer, run, task, settings). Try again clears the fixture's limit.
import '@fontsource-variable/inter';
import '@fontsource/jetbrains-mono/400.css';
import '@/styles/tailwind.css';
import '@/styles/tokens.css';
import '@/styles/markdown.css';
import '@/styles/global.css';

import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';

import { answer, snapshot } from './fixture';

const theme = new URLSearchParams(location.search).get('theme') === 'dark' ? 'dark' : 'light';
document.documentElement.dataset.theme = theme;
document.documentElement.style.colorScheme = theme;

// Before the store loads: it reads `__TAURI_INTERNALS__` when it does.
mockIPC(
  (cmd, args) => {
    if (cmd === 'snapshot') return snapshot();
    // The run page then reads its log with `run.log`, as under the dev bridge.
    if (cmd === 'run_log') throw new Error('no run_log here');
    if (cmd === 'call') {
      const { method, params } = args as { method: string; params: Record<string, unknown> };
      return answer(method, params);
    }
    return null;
  },
  { shouldMockEvents: true }
);

mockWindows('main');

void import('./Gallery').then(async ({ start }) => start());
