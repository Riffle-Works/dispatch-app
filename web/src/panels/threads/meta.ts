import { MessagesSquareIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

/** Your mail as conversations: what waits on you, then channels, then direct. */
export const meta: PanelMeta = {
  name: 'threads',
  title: 'Threads',
  icon: MessagesSquareIcon,
  place: 'main',
  nav: { section: 'team', order: 10 },
};
