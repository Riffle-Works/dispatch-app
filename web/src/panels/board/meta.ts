import { KanbanSquareIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'board',
  title: 'Board',
  icon: KanbanSquareIcon,
  place: 'main',
  nav: { section: 'main', order: 20 },
  key: 'mod+2',
};
