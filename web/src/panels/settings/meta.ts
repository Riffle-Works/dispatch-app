import { Settings2Icon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'settings',
  title: 'Settings',
  icon: Settings2Icon,
  place: 'main',
  nav: { section: 'more', order: 90 },
};
