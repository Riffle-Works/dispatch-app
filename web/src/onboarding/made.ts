// What this run of setup did, and the last step's scan and ticks, kept
// while the person moves back and forth so the Mac is read once per run,
// and saved with the step so a restart resumes with them.
import { useSyncExternalStore } from 'react';

import { type Proposal, restore, type Scan } from './model';

export type Made = {
  agents: boolean;
  notifications: boolean;
  disk: boolean;
  /** Signed in to Linear. */
  linear: boolean;
  /** Folders added as projects in this run. */
  added: string[];
  scan: Scan | null;
  proposal: Proposal | null;
  /** Why the scan failed, if it did. */
  scanNote: string | null;
};

const fresh = (): Made => ({
  agents: false,
  notifications: false,
  disk: false,
  linear: false,
  added: [],
  scan: null,
  proposal: null,
  scanNote: null,
});

let made = fresh();
const subs = new Set<() => void>();

export function setMade(change: Partial<Made> | ((m: Made) => Partial<Made>)) {
  made = { ...made, ...(typeof change === 'function' ? change(made) : change) };
  subs.forEach((f) => f());
}

/** Starts a run afresh (setup opened again from Settings). */
export function resetMade() {
  made = fresh();
  subs.forEach((f) => f());
}

/** Picks up a run a restart cut off (`onboarding.json`). */
export function restoreMade(saved: Record<string, unknown>) {
  made = restore(fresh(), saved);
  subs.forEach((f) => f());
}

export const useMade = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => made
  );

export const madeNow = () => made;
