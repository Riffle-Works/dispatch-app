import { InboxIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

/** What waits on you, then what arrived. Its `Slot` sits at the sidebar's top,
 *  above the pins; All there opens this page in the middle. */
export const meta: PanelMeta = {
  name: 'comingin',
  title: 'Coming in',
  icon: InboxIcon,
  place: 'main',
  count: (s) => s.overseer.items.length,
  attention: true,
};
