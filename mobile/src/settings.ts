import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';

import { DEFAULT_PREFS, parsePrefs, type Prefs } from './prefs';

// The person's settings (src/prefs.ts), kept in the keychain beside the
// pairing. Readable after the first unlock, unlike the pairing keys, so the
// background check can read them while the phone is locked; they hold no
// secret. One copy in memory, shared by every screen and the watcher.

const PREFS_KEY = 'dispatch.prefs.v1';

let current: Prefs = DEFAULT_PREFS;
let loaded = false;
let loading: Promise<Prefs> | null = null;
const listeners = new Set<() => void>();

function publish(next: Prefs): void {
  current = next;
  for (const listener of listeners) listener();
}

/** Reads the stored settings once; later calls get the same answer. */
export function readPrefs(): Promise<Prefs> {
  if (loaded) return Promise.resolve(current);
  loading ??= SecureStore.getItemAsync(PREFS_KEY)
    .then(parsePrefs, () => DEFAULT_PREFS)
    .then((prefs) => {
      loaded = true;
      publish(prefs);
      return prefs;
    });
  return loading;
}

/** Applies a change to the settings and stores the result. */
export function updatePrefs(change: (prefs: Prefs) => Prefs): Prefs {
  const next = change(current);
  publish(next);
  void SecureStore.setItemAsync(PREFS_KEY, JSON.stringify(next), {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  }).catch(() => {
    // Unsaved settings only cost this change after a relaunch.
  });
  return next;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  void readPrefs();
  return () => {
    listeners.delete(listener);
  };
}

/** The settings as they change; the defaults until the keychain is read. */
export function usePrefs(): Prefs {
  return useSyncExternalStore(subscribe, () => current);
}
