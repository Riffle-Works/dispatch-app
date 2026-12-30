import { SendIcon } from 'lucide-react';

import { openCount } from '@/components/followups-model';
import type { PanelMeta } from '@/shell/registry';

/** Beside the Overseer: your follow-ups, then runs at work, ready to land, and what failed. */
export const meta: PanelMeta = {
  name: 'goingout',
  title: 'Going out',
  icon: SendIcon,
  place: 'right',
  count: (s) => openCount(s.lists.followups),
};
