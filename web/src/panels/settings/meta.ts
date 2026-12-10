import { Settings2Icon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'settings',
  title: 'Settings',
  icon: Settings2Icon,
  place: 'main',
  // Off the sidebar: the gear in its footer and ⌘, open it.
};
