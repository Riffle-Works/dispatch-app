import { WorkflowIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'graph',
  title: 'Graph',
  icon: WorkflowIcon,
  place: 'main',
  nav: { section: 'workspace', order: 40 },
};
