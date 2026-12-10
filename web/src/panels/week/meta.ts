import { CalendarCheckIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'week',
  title: 'My week',
  icon: CalendarCheckIcon,
  place: 'main',
  nav: { section: 'main', order: 30 },
};
