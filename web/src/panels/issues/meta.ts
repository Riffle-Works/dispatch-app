import { ListTodoIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'issues',
  title: 'Tasks',
  icon: ListTodoIcon,
  place: 'main',
  nav: { section: 'main', order: 20 },
};
