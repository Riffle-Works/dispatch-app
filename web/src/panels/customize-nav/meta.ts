import { SlidersHorizontalIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

/** Customize's front page: the area for changing the app itself. */
export const meta: PanelMeta = {
  name: 'customize-nav',
  title: 'Customize',
  icon: SlidersHorizontalIcon,
  place: 'main',
  // Off the sidebar: Settings shows Customize's pages; ⌘K still finds this one.
};
