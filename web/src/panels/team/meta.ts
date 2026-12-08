import { UsersIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

/** What your coworkers' agents are doing in the projects you share. */
export const meta: PanelMeta = {
  name: 'team',
  title: 'Team',
  icon: UsersIcon,
  place: 'main',
  nav: { section: 'team', order: 20 },
  // Teammates' live sessions.
  count: (s) => (s.lists.teammates as { state?: string }[] | undefined)?.filter((x) => x.state !== 'ended').length,
};
