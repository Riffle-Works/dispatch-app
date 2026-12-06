// The panel files in the app folder (see file-panels.tsx), without loading the
// compiler: the shell needs the list at start, the compiler only when one shows.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useEffect, useState } from 'react';

import { inTauri } from '@/core/store';

export type PanelFile = { name: string; stamp: string; path: string | null };

export function usePanelFiles() {
  const [files, setFiles] = useState<PanelFile[]>([]);
  useEffect(() => {
    if (!inTauri) return;
    const read = () => invoke<{ files: PanelFile[] }>('panel_files').then((r) => setFiles(r.files));
    void read();
    const off = listen('panels://changed', () => void read());
    return () => void off.then((f) => f());
  }, []);
  return files;
}
