import { UsersIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'allocation',
  title: 'Allocation',
  icon: UsersIcon,
  place: 'main',
  nav: { section: 'workspace', order: 20 },
};
