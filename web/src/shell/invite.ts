// A team invite link the person opened elsewhere (a browser, a chat): the
// host keeps one that came before the page was ready (`invite_take`) and
// sends later ones as `invite://open`. It waits here until the person joins
// or dismisses it. Setup shows it as its Join your team step; otherwise the
// Team page opens with it filled in.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useSyncExternalStore } from 'react';

import { inTauri } from '@/core/store';

import { show } from './nav';
import { welcomeIsOpen } from './welcome';

let link: string | null = null;
const subs = new Set<() => void>();
const set = (next: string | null) => {
  link = next;
  subs.forEach((f) => f());
};

function receive(next: string | null) {
  if (!next) return;
  set(next);
  // Setup, when it covers the window, shows the link itself.
  if (!welcomeIsOpen()) show('team', { invite: next });
}

/** Takes a link opened before the page was ready, then listens for more. */
export function startInvites() {
  if (!inTauri) return;
  void invoke<string | null>('invite_take')
    .then(receive)
    .catch(() => {});
  void listen<string>('invite://open', (e) => {
    void invoke('invite_take').catch(() => {});
    receive(e.payload);
  });
}

/** The link waiting to be used, until `clearInvite`. */
export const useInvite = () =>
  useSyncExternalStore(
    (f) => (subs.add(f), () => void subs.delete(f)),
    () => link
  );

/** Joined or dismissed: forget the waiting link. */
export const clearInvite = () => set(null);
