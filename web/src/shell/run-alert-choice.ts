// Which finished runs this Mac tells the person about, kept per viewer:
// Settings → Notifications sets it, `AskAlerts.tsx` reads it. All on at first.
import { useSyncExternalStore } from 'react';

import type { RunKinds } from './run-alerts';

const KEY = 'alerts.runs';
const subs = new Set<() => void>();
let kinds: RunKinds = (() => {
  let v: Partial<RunKinds> | null = null;
  try {
    v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<RunKinds> | null;
  } catch {}
  return { ready: v?.ready !== false, failed: v?.failed !== false };
})();

export const runKinds = () => kinds;
export function setRunKinds(change: Partial<RunKinds>) {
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
