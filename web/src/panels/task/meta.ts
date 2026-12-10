import { SquareDotIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

// A detail page: opened with `show('task', { project, id })`, not from the
// sidebar. ⌘K still opens it on the last task shown.
export const meta: PanelMeta = {
  name: 'task',
  title: 'Task',
  icon: SquareDotIcon,
  place: 'main',
  detail: true,
};
