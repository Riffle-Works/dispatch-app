import { ActivityIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

/** What changed in the app folder while the window is open, with undo. */
export const meta: PanelMeta = {
  name: 'customize-live',
  title: 'Live',
  icon: ActivityIcon,
  place: 'main',
  // Off the sidebar: Customize's page lists it, and ⌘K finds it.
};
