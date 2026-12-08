import { ListTodoIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'issues',
  title: 'Issues',
  icon: ListTodoIcon,
  place: 'main',
  nav: { section: 'main', order: 12 },
};
