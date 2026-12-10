import { PaletteIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

/** Appearance, picked by sight. */
export const meta: PanelMeta = {
  name: 'customize-look',
  title: 'Look',
  icon: PaletteIcon,
  place: 'main',
  // Off the sidebar: a page of Settings, and ⌘K finds it.
};
