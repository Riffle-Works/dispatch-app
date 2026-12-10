import { Settings2Icon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'settings',
  title: 'Settings',
  icon: Settings2Icon,
  place: 'main',
  // In More as well as the footer's gear and ⌘,: easy to find.
  nav: { section: 'more', order: 90 },
};
