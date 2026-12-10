import { SparklesIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

/** Say what should change; Claude or Codex edits the app folder. */
export const meta: PanelMeta = {
  name: 'customize',
  title: 'Change with an agent',
  icon: SparklesIcon,
  place: 'main',
  // Off the sidebar: Customize's page lists it, and ⌘K finds it.
};
