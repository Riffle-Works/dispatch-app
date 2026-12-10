import { MonitorDotIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

// A detail page: opened with `show('session', { session })` from a row in
// Sessions whose agent has no run or terminal here (Claude Code or Codex
// attached over MCP). ⌘K opens the last one shown.
export const meta: PanelMeta = {
  name: 'session',
  title: 'Session',
  icon: MonitorDotIcon,
  place: 'main',
  detail: true,
};
