import { KanbanSquareIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'board',
  title: 'Board',
  icon: KanbanSquareIcon,
  place: 'main',
  // Off the sidebar: each project row there opens it, and ⌘K finds it.
};
