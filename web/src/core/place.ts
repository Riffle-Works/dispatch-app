// The host's three commands behind Settings › Always on: this Mac's own core,
// whichever core the window shows; choosing which that is; and opening again,
// since everything on screen belongs to one core.
import { invoke } from '@tauri-apps/api/core';

import type { CoreMethod, CoreMethods } from './methods.gen';

/** Any method of this Mac's own core, started when it is not running. */
export function callHere<M extends CoreMethod>(method: M, params: CoreMethods[M]['params']) {
  return invoke<CoreMethods[M]['result']>('call_here', { method, params });
}

/** `project.move`, which the vendored schema does not have yet. */
export type Moved = { project: string; machine: string; path: string; files: number; notes: string[] };
export const moveProject = (project: string, to: string) =>
  invoke<Moved>('call_here', { method: 'project.move', params: { project, to } });

/** Makes `machine` (null: this Mac) where Dispatch runs, and opens there. The
 *  machine must answer first, so a wrong choice changes nothing. */
export async function runOn(machine: string | null) {
  await invoke('place_use', { machine });
  await invoke('app_relaunch');
}
