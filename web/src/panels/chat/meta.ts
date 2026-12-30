import { HistoryIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

// A detail page: `show('chat', { chat })` from an imported row in Sessions.
export const meta: PanelMeta = {
  name: 'chat',
  title: 'Claude session',
  icon: HistoryIcon,
  place: 'main',
  detail: true,
};
