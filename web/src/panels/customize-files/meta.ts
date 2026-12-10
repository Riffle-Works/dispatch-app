import { FolderIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

/** Every panel and settings file, shipped or yours, and whether it loads. */
export const meta: PanelMeta = {
  name: 'customize-files',
  title: 'What you can change',
  icon: FolderIcon,
  place: 'main',
  // Off the sidebar: a page of Settings, and ⌘K finds it.
};
