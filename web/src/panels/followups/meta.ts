import { ListTodoIcon } from 'lucide-react';

import { openCount } from '@/components/followups';
import type { PanelMeta } from '@/shell/registry';

// Follow-ups: the todo items your sessions and runs left you, grouped by the
// session that produced them, snoozed ones too. The open ones are beside the
// Overseer (panels/goingout). Opened with `show('followups', { session? })`.
export const meta: PanelMeta = {
  name: 'followups',
  title: 'Follow-ups',
  icon: ListTodoIcon,
  place: 'main',
  nav: { section: 'more', order: 5 },
  count: (s) => openCount(s.lists.followups),
  attention: false,
};
