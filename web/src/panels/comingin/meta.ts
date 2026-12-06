import { InboxIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

/** Beside the Overseer: what waits on you, then what arrived. */
export const meta: PanelMeta = { name: 'comingin', title: 'Coming in', icon: InboxIcon, place: 'left' };
