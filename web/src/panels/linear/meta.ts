import { WaypointsIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'linear',
  title: 'Linear import',
  icon: WaypointsIcon,
  place: 'main',
  // Off the sidebar: Tasks' import line opens it, and ⌘K finds it.
};
