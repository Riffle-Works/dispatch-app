import { MonitorDotIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

import { asksYou, type Session } from './model';

export const meta: PanelMeta = {
  name: 'sessions',
  title: 'Sessions',
  icon: MonitorDotIcon,
  place: 'main',
  nav: { section: 'more', order: 10 },
  // Your sessions in Needs you: a question or approval of theirs waits on you.
  count: (s) => {
    const asks = new Set(s.overseer.items.flatMap((i) => (i.session ? [i.session] : [])));
    let n = 0;
    for (const x of (s.lists.sessions ?? []) as Session[]) if (asksYou(x, asks)) n++;
    return n || undefined;
  },
  attention: true,
};
