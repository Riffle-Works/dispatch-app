// Whether the first-run welcome (`src/onboarding`) covers the window: on a
// launch with no `onboarded` flag in the app home, or when Settings opens it
// again. Finishing or skipping it writes the flag. An existing install (a
// `settings.json`, checked in Rust, or projects in the core) is marked
// seen instead. A run cut off by a restart resumes at its saved step.
import { invoke } from '@tauri-apps/api/core';
import { useSyncExternalStore } from 'react';

import { inTauri, whenProjects } from '@/core/store';
import { resetMade, restoreMade } from '@/onboarding/made';
import { resumeAt, welcomeOnLaunch, type Step } from '@/onboarding/model';

/** `seen`: the steps already visited, when resuming. */
type Welcome = { open: boolean; step: Step; seen: Step[] };

let state: Welcome = { open: false, step: 'splash', seen: [] };
const subs = new Set<() => void>();
const set = (next: Welcome) => {
  state = next;
  subs.forEach((f) => f());
};

/** Opens the welcome when this app home has never finished it. `step` (the
 *  `DISPATCH_WELCOME` launch option) opens it at a step, for screenshots. */
export function startWelcome(step?: Step) {
  if (step) return set({ open: true, step, seen: [] });
  if (!inTauri) return;
  void invoke<{ done: boolean; progress: unknown }>('onboarding_state')
    .then((r) => {
      if (r.done) return;
      // Before the projects check: a run that added some is still a run.
      const left = resumeAt(r.progress);
      if (left) {
        restoreMade(left.made);
        return set({ open: true, step: left.step, seen: left.seen });
      }
      whenProjects(3000, (projects) => {
        const what = welcomeOnLaunch(false, projects);
        if (what === 'skip') void invoke('onboarding_set', { done: true }).catch(() => {});
        if (what === 'show') set({ open: true, step: 'splash', seen: [] });
      });
    })
    .catch(() => {});
}

/** Runs setup again, from its first page (Settings › Setup). */
export function openWelcome() {
  resetMade();
  set({ open: true, step: 'welcome', seen: [] });
}

/** Closes it and remembers it was seen, finished or skipped. */
export function closeWelcome() {
  set({ ...state, open: false });
  if (inTauri) void invoke('onboarding_set', { done: true }).catch(() => {});
}

/** Whether setup covers the window now. */
export const welcomeIsOpen = () => state.open;

export const useWelcome = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => state
  );
