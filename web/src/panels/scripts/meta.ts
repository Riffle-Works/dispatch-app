import { PlayIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'scripts',
  title: 'Scripts',
  icon: PlayIcon,
  place: 'main',
  nav: { section: 'more', order: 41 },
};
