import * as Notifications from 'expo-notifications';
import { type Href, router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { setBackgroundCheck } from './background';
import { store } from './cache';
import type { Attention, Run } from './core';
import { useStoreKey } from './live';
import { checkForBrief, checkForNews } from './news';
import { useAttention, useRuns } from './queries';
import { useRemote } from './remote';
import { usePrefs } from './settings';

// Notifications while the app runs, and what a tap on one opens. While open,
// the core's live events keep what waits and the runs current in the shared
// store (src/queries.ts); the watcher looks at each change for news
// (src/news.ts). While closed, the background check (src/background.ts)
// does the same now and then. Every notification is local.

// A banner shows while the app is open too (the person may be on another
// tab), but quietly.
Notifications.setNotificationHandler({
  handleNotification: () => {
    const open = AppState.currentState === 'active';
    return Promise.resolve({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: !open,
      shouldSetBadge: true,
    });
  },
});

/** Where iOS stands on this app's notifications. */
export type Permission = 'granted' | 'denied' | 'undetermined';

function permissionOf(p: Notifications.NotificationPermissionsStatus) {
  if (p.granted) return 'granted';
  return p.canAskAgain ? 'undetermined' : 'denied';
}

/** Asks iOS to allow notifications. Once the person said no, iOS will not
 *  ask again: only its Settings app can change it. */
export async function askPermission(): Promise<Permission> {
  return permissionOf(
    await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowBadge: true, allowSound: true },
    })
  );
}

/** The current permission, read again whenever the app comes to the front
 *  (it may have changed in iOS Settings meanwhile). */
export function usePermission(): Permission | null {
  const [permission, setPermission] = useState<Permission | null>(null);
  useEffect(() => {
    const read = () =>
      void Notifications.getPermissionsAsync().then(
        (p) => setPermission(permissionOf(p)),
        () => setPermission(null)
      );
    read();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') read();
    });
    return () => sub.remove();
  }, []);
  return permission;
}

/** How long a burst of changes settles before a look. */
const SETTLE_MS = 1000;

/**
 * Renders nothing. Looks for news each time what waits or the runs change
 * on the Mac in use, keeps the background check registered as the settings
 * say, and opens what a tapped notification points at.
 */
export function NotificationWatcher() {
  const { client, status, paired, switchTo, subscribe } = useRemote();
  const prefs = usePrefs().notifications;
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const attentionKey = useStoreKey('attention');
  const runsKey = useStoreKey('runs');
  // Keeps both live while the app runs, whatever tab is open.
  useAttention();
  useRuns();

  const wantBackground = prefs.enabled && prefs.background;
  useEffect(() => {
    void setBackgroundCheck(wantBackground).catch(() => undefined);
  }, [wantBackground]);

  useEffect(() => {
    if (!prefs.enabled)
      void Notifications.setBadgeCountAsync(0).catch(() => undefined);
  }, [prefs.enabled]);

  const ready = status.kind === 'ready';
  useEffect(() => {
    if (!prefs.enabled || !ready || client === null || paired === null) return;
    // Only data read this session counts: the last launch's, drawn from
    // disk, may hold what was answered since.
    const fresh = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const changed = (key: string) => () => {
      fresh.add(key);
      if (fresh.size < 2 || timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        const attention = store.get<Attention>(attentionKey);
        const runs = store.get<Run[]>(runsKey);
        if (attention === undefined || runs === undefined) return;
        void checkForNews(paired, attention, runs, prefsRef.current).catch(
          () => undefined
        );
      }, SETTLE_MS);
    };
    const offAttention = store.subscribe(attentionKey, changed(attentionKey));
    const offRuns = store.subscribe(runsKey, changed(runsKey));
    // Read both now: on connecting, and when notifications were just turned
    // on, the first look must not wait for the next event.
    void store
      .load(attentionKey, () => client.call('overseer.attention', {}))
      .catch(() => undefined);
    void store
      .load(runsKey, () =>
        client.call('run.list', { all: true }).then((r) => r.runs)
      )
      .catch(() => undefined);
    return () => {
      offAttention();
      offRuns();
      if (timer !== null) clearTimeout(timer);
    };
  }, [prefs.enabled, ready, client, paired, attentionKey, runsKey]);

  // The morning brief: looked for on connecting, and when its line comes.
  useEffect(() => {
    if (!prefs.enabled || !ready || client === null || paired === null) return;
    const check = () =>
      void checkForBrief(paired, client, prefsRef.current).catch(
        () => undefined
      );
    check();
    return subscribe((event) => {
      const line = event.line as { role?: string } | undefined;
      if (event.type === 'overseer.line' && line?.role === 'brief') check();
    });
  }, [prefs.enabled, ready, client, paired, subscribe]);

  // A tap opens what the notification was about, on the Mac it came from.
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);
  const activeId = paired?.daemonId ?? null;
  const open = useCallback(
    async (url: string, daemonId: string | null) => {
      if (daemonId !== null && daemonId !== activeId) await switchTo(daemonId);
      router.push(url as Href);
    },
    [activeId, switchTo]
  );
  useEffect(() => {
    if (response === undefined || response === null) return;
    const id = response.notification.request.identifier;
    if (handled.current === id) return;
    handled.current = id;
    const data = response.notification.request.content.data ?? {};
    void open(
      typeof data.url === 'string' ? data.url : '/',
      typeof data.daemonId === 'string' ? data.daemonId : null
    );
  }, [response, open]);

  return null;
}
