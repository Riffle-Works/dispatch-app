import { SparklesIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'overseer',
  title: 'Overseer',
  icon: SparklesIcon,
  place: 'main',
  nav: { section: 'main', order: 10 },
  sides: true,
  key: 'mod+1',
};
