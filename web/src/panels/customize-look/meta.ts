import { PaletteIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

/** Appearance, picked by sight. */
export const meta: PanelMeta = {
  name: 'customize-look',
  title: 'Look',
  icon: PaletteIcon,
  place: 'main',
  // Off the sidebar: Customize's page lists it, and ⌘K finds it.
};
