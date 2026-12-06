import { SendIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

/** Beside the Overseer: runs at work, ready to land, and what failed. */
export const meta: PanelMeta = { name: 'goingout', title: 'Going out', icon: SendIcon, place: 'right' };
