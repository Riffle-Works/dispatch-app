import { BotIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

// A detail page: opened with `show('run', { run, terminal? })` from a task's
// runs or a session, not from the sidebar. ⌘K opens the last run shown.
export const meta: PanelMeta = {
  name: 'run',
  title: 'Run',
  icon: BotIcon,
  place: 'main',
  detail: true,
};
