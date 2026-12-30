import { Directory, File, Paths } from 'expo-file-system';
import * as Notifications from 'expo-notifications';

import { store } from './cache';
import type { Attention, MorningBrief, Run } from './core';
import type { Paired } from './macs';
import { look, lookAtBrief, notificationFor, parseSeen } from './notify';
import type { NotifyPrefs } from './prefs';
import type { CoreClient } from './rpc';
import { type Titles, titleKey } from './titles';

// Turning a look at the Mac into a notification: the one step both the open
// app (src/notifications.tsx) and the background check (src/background.ts)
// take. The rules are in src/notify.ts; this keeps what was seen, per Mac,
// in a file (readable while the phone is locked), and hands iOS the
// notification and the badge.

function seenFile(daemonId: string): File | null {
  try {
    const dir = new Directory(Paths.document, 'dispatch-notify-v1');
    if (!dir.exists) dir.create({ idempotent: true, intermediates: true });
    return new File(dir, `${daemonId.replace(/[^A-Za-z0-9._-]/g, '_')}.json`);
  } catch {
    return null;
  }
}

function readSeen(daemonId: string): string[] | null {
  try {
    const file = seenFile(daemonId);
    return file?.exists === true ? parseSeen(file.textSync()) : null;
  } catch {
    return null;
  }
}

function writeSeen(daemonId: string, seen: readonly string[]): void {
  try {
    const file = seenFile(daemonId);
    if (file === null) return;
    file.writeSync(JSON.stringify(seen));
  } catch {
    // Unwritten, the next look sees the same news again; the notification's
    // identifier below keeps it to one on screen.
  }
}

// Looks run one after another, so the open app and a background wake never
// diff against the same record twice.
let chain: Promise<unknown> = Promise.resolve();

/**
 * Notifies about what is new on `mac` since the last look, as `prefs`
 * allows, sets the app badge to what waits on the person, and remembers
 * what was there. The first look at a Mac only remembers.
 */
export function checkForNews(
  mac: Paired,
  attention: Attention,
  runs: readonly Run[],
  prefs: NotifyPrefs
): Promise<void> {
  const run = chain.then(async () => {
    if (!prefs.enabled) return;
    const result = look(readSeen(mac.daemonId), attention, runs, prefs);
    writeSeen(mac.daemonId, result.seen);
    const titles = store.get<Titles>(`${mac.daemonId}/titles`);
    const note = notificationFor(
      result.news,
      mac.daemonName,
      (project, task) => titles?.[titleKey(project, task)] ?? null
    );
    if (note !== null)
      await Notifications.scheduleNotificationAsync({
        // The news it carries: posting the same batch twice replaces it.
        identifier: `${mac.daemonId}:${result.news.map((n) => n.key).join(',')}`,
        content: {
          title: note.title,
          body: note.body,
          sound: 'default',
          data: { url: note.url, daemonId: mac.daemonId },
        },
        trigger: null,
      });
    await Notifications.setBadgeCountAsync(result.badge);
  });
  chain = run.catch(() => undefined);
  return run;
}

/** Notifies about the morning brief `mac` posted since the last look, once.
 *  A core from before the brief has none to tell of. */
export function checkForBrief(
  mac: Paired,
  client: Pick<CoreClient, 'call'>,
  prefs: NotifyPrefs
): Promise<void> {
  const run = chain.then(async () => {
    if (!prefs.enabled || !prefs.brief) return;
    let latest: MorningBrief | null;
    try {
      latest = (await client.call('overseer.brief.get', {})).latest ?? null;
    } catch {
      return;
    }
    // Kept beside what was seen of the rest, in a file of its own.
    const key = `${mac.daemonId}-brief`;
    const kept = readSeen(key);
    const last = kept === null ? undefined : (Number(kept[0]) || null);
    const result = lookAtBrief(last, latest, Date.now());
    writeSeen(key, result.seen === null ? [] : [String(result.seen)]);
    if (result.note !== null)
      await Notifications.scheduleNotificationAsync({
        identifier: `${key}:${result.seen}`,
        content: {
          title: result.note.title,
          body: result.note.body,
          sound: 'default',
          data: { url: result.note.url, daemonId: mac.daemonId },
        },
        trigger: null,
      });
  });
  chain = run.catch(() => undefined);
  return run;
}

/** Forgets what the phone saw on every Mac, so the next look only
 *  remembers. Used when notifications are turned on after being off, which
 *  would otherwise announce all that happened meanwhile. */
export function resetNews(): void {
  try {
    const dir = new Directory(Paths.document, 'dispatch-notify-v1');
    if (dir.exists) dir.delete();
  } catch {
    // Nothing kept is nothing to forget.
  }
}
