import { MonitorDotIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

const NEEDS = new Set(['blocked', 'error', 'stalled']);
type S = { remote?: boolean; state?: string | null };

export const meta: PanelMeta = {
  name: 'sessions',
  title: 'Sessions',
  icon: MonitorDotIcon,
  place: 'main',
  nav: { section: 'workspace', order: 30 },
  // Your sessions in Needs you (blocked, error, stalled): each waits on you.
  count: (s) => {
    let n = 0;
    for (const x of (s.lists.sessions ?? []) as S[]) if (NEEDS.has(x.state ?? '') && x.remote !== true) n++;
    return n || undefined;
  },
  attention: true,
};
