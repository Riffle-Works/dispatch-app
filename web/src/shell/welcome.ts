// Whether the first-run welcome (`src/onboarding`) covers the window: on a
// launch with no `onboarded` flag in the app home, or when Settings opens it
// again. Finishing or skipping it writes the flag. An existing install (a
// `settings.json`, checked in Rust, or projects in the core) is marked
// seen instead.
import { invoke } from '@tauri-apps/api/core';
import { useSyncExternalStore } from 'react';

import { inTauri, whenProjects } from '@/core/store';
import { resetMade } from '@/onboarding/made';
import { welcomeOnLaunch, type Step } from '@/onboarding/model';

type Welcome = { open: boolean; step: Step };

let state: Welcome = { open: false, step: 'splash' };
const subs = new Set<() => void>();
const set = (next: Welcome) => {
  state = next;
  subs.forEach((f) => f());
};

/** Opens the welcome when this app home has never finished it. `step` (the
 *  `DISPATCH_WELCOME` launch option) opens it at a step, for screenshots. */
export function startWelcome(step?: Step) {
  if (step) return set({ open: true, step });
  if (!inTauri) return;
  void invoke<{ done: boolean }>('onboarding_state')
    .then((r) => {
      if (r.done) return;
      whenProjects(3000, (projects) => {
        const what = welcomeOnLaunch(false, projects);
        if (what === 'skip') void invoke('onboarding_set', { done: true }).catch(() => {});
        if (what === 'show') set({ open: true, step: 'splash' });
      });
    })
    .catch(() => {});
}

/** Runs setup again, from its first page (Settings › Setup). */
export function openWelcome() {
  resetMade();
  set({ open: true, step: 'welcome' });
}

/** Closes it and remembers it was seen, finished or skipped. */
export function closeWelcome() {
  set({ ...state, open: false });
  if (inTauri) void invoke('onboarding_set', { done: true }).catch(() => {});
}

export const useWelcome = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => state
  );
