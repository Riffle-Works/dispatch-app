// Which finished runs this Mac tells the person about, and whether it tells
// them of the morning brief, kept per viewer:
// Settings → Notifications sets it, `AskAlerts.tsx` reads it. All on at first.
import { useSyncExternalStore } from 'react';

import type { RunKinds } from './run-alerts';

const KEY = 'alerts.runs';
/** What this Mac notifies about, besides asks. */
export type AlertKinds = RunKinds & { brief: boolean };
const subs = new Set<() => void>();
let kinds: AlertKinds = (() => {
  let v: Partial<AlertKinds> | null = null;
  try {
    v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<AlertKinds> | null;
  } catch {}
  return { ready: v?.ready !== false, failed: v?.failed !== false, brief: v?.brief !== false };
})();

export const runKinds = () => kinds;
export function setRunKinds(change: Partial<AlertKinds>) {
  kinds = { ...kinds, ...change };
  try {
    localStorage.setItem(KEY, JSON.stringify(kinds));
  } catch {}
  subs.forEach((f) => f());
}
export const useRunKinds = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => kinds
  );
