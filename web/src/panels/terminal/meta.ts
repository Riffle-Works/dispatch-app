import { SquareTerminalIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

type T = { state?: string };

export const meta: PanelMeta = {
  name: 'terminal',
  title: 'Terminal',
  icon: SquareTerminalIcon,
  place: 'main',
  nav: { section: 'workspace', order: 40 },
  // Live terminals.
  count: (s) => {
    let n = 0;
    for (const x of (s.lists.terminals ?? []) as T[]) if (x.state === 'live') n++;
    return n || undefined;
  },
};
