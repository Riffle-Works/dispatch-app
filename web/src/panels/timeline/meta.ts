import { GanttChartIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'timeline',
  title: 'Timeline',
  icon: GanttChartIcon,
  place: 'main',
  nav: { section: 'workspace', order: 30 },
};
