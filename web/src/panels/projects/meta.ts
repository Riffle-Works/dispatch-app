import { FolderKanbanIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'projects',
  title: 'Projects',
  icon: FolderKanbanIcon,
  place: 'main',
  nav: { section: 'workspace', order: 10 },
};
