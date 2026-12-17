// The one way the window opens an outside link: the host's `open_url` (the
// default browser, http and https only). In a plain browser (dev), a new tab.
import { invoke } from '@tauri-apps/api/core';

import { inTauri } from '@/core/store';
import type { Open } from '@/lib/outside';

export const openOutside: Open = async (url) => {
  if (inTauri) return invoke<void>('open_url', { url });
  window.open(url, '_blank', 'noopener');
};
