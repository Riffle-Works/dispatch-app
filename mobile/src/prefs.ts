// The person's settings on this phone, as the Mac tab edits them. Pure: the
// defaults and the reading of what was stored are tested without a keychain.
// src/settings.ts keeps them.

/** Which kinds of notification the person wants (src/notify.ts). */
export interface NotifyKinds {
  /** Something waits on you: an approval, a question, an Overseer action. */
  waiting: boolean;
  /** A run failed or its checks did. */
  failed: boolean;
  /** A run is ready to merge. */
  ready: boolean;
}

export interface NotifyPrefs extends NotifyKinds {
  /** The Mac's morning brief came. */
  brief: boolean;
  /** The master switch. Off means no notification and no badge. */
  enabled: boolean;
  /** Let iOS wake the app now and then to check while it is closed. */
  background: boolean;
}

export interface Prefs {
  notifications: NotifyPrefs;
}

/** Notifications start off: iOS asks for permission when the person turns
 *  them on, so the prompt comes with its reason. */
export const DEFAULT_PREFS: Prefs = {
  notifications: {
    enabled: false,
    waiting: true,
    failed: true,
    ready: true,
    brief: true,
    background: true,
  },
};

const bool = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

/** The stored settings, each field falling back to its default when missing
 *  or of the wrong type, so a newer build reads an older one's settings. */
export function parsePrefs(text: string | null): Prefs {
  if (text === null) return DEFAULT_PREFS;
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return DEFAULT_PREFS;
  }
  if (typeof value !== 'object' || value === null) return DEFAULT_PREFS;
  const raw = (value as { notifications?: unknown }).notifications;
  const n = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<
    string,
    unknown
  >;
  const d = DEFAULT_PREFS.notifications;
  return {
    notifications: {
      enabled: bool(n.enabled, d.enabled),
      waiting: bool(n.waiting, d.waiting),
      failed: bool(n.failed, d.failed),
      ready: bool(n.ready, d.ready),
      brief: bool(n.brief, d.brief),
      background: bool(n.background, d.background),
    },
  };
}
