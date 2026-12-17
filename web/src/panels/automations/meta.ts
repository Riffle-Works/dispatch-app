import { ZapIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

// Automations (Autopilot): Overseer turns a schedule or an event starts. Also
// a page in Settings › Work.
export const meta: PanelMeta = {
  name: 'automations',
  title: 'Automations',
  icon: ZapIcon,
  place: 'main',
  nav: { section: 'more', order: 65 },
};
