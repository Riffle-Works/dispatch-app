import { FileTextIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

/** A project's docs: plans, specs and notes, searchable. */
export const meta: PanelMeta = {
  name: 'docs',
  title: 'Docs',
  icon: FileTextIcon,
  place: 'main',
  nav: { section: 'workspace', order: 30 },
};
