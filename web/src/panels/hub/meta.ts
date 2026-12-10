import { PackageIcon } from 'lucide-react';

import type { PanelMeta } from '@/shell/registry';

// Off the sidebar: a page of Settings, and ⌘K finds it.
export const meta: PanelMeta = {
  name: 'hub',
  title: 'Hub',
  icon: PackageIcon,
  place: 'main',
};
