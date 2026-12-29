import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { AppState } from 'react-native';

import { store } from './cache';
import { waitForReady } from './connection';
import { activeMac } from './macs';
import { checkForBrief, checkForNews } from './news';
import { connectionFor, readMacs } from './remote';
import { CoreClient } from './rpc';
import { readPrefs } from './settings';

// The check iOS runs now and then while the app is closed. With no push
// (that needs APNs), this is how a question from an agent reaches a phone in
// a pocket: iOS wakes the app, it connects to the Mac through the relay as
// the open app does, reads what waits and the runs, notifies, and hangs up.
//
// iOS decides when: 15 minutes apart at best, less for apps used less, never
// in Low Power Mode or after the app is swiped away. The pairing keys are
// readable only while the phone is unlocked, so a wake while it is locked
// fails and waits for the next. A safety net, not a live feed.

const TASK = 'dispatch.check-mac';
/** iOS gives a background task about 30 seconds; leave room to post. */
const TIMEOUT_MS = 12_000;

/** One background look at the Mac in use. */
async function checkMac(): Promise<void> {
  const prefs = (await readPrefs()).notifications;
  if (!prefs.enabled || !prefs.background) return;
  // The open app watches the live events already.
  if (AppState.currentState === 'active') return;
  const mac = activeMac(await readMacs());
  if (mac === null) return;
  const connection = connectionFor(mac);
  const client = new CoreClient(
    { send: (text) => connection.sendRpc(text) },
    TIMEOUT_MS
  );
  const off = connection.onRpc((text) => client.receive(text));
  connection.start();
  try {
    await waitForReady(connection, TIMEOUT_MS);
    const [attention, runs] = await Promise.all([
      client.call('overseer.attention', {}),
      client.call('run.list', { all: true }).then((r) => r.runs),
    ]);
    // The next launch draws what was just read.
    store.set(`${mac.daemonId}/attention`, attention);
    store.set(`${mac.daemonId}/runs`, runs);
    store.flush();
    await checkForNews(mac, attention, runs, prefs);
    await checkForBrief(mac, client, prefs);
  } finally {
    off();
    connection.stop();
  }
}

// Defined when the bundle loads, before iOS asks for the task:
// app/_layout.tsx imports this module for that.
TaskManager.defineTask(TASK, async () => {
  try {
    await checkMac();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    // The Mac asleep, the phone offline or locked: next time.
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** Asks iOS for the background check, or withdraws the ask. */
export async function setBackgroundCheck(on: boolean): Promise<void> {
  const registered = await TaskManager.isTaskRegisteredAsync(TASK);
  if (on && !registered)
    await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 15 });
  else if (!on && registered) await BackgroundTask.unregisterTaskAsync(TASK);
}

/** Whether iOS lets this app run in the background at all (not in Low
 *  Power Mode, nor with Background App Refresh off for Dispatch). */
export async function backgroundAvailable(): Promise<boolean> {
  return (
    (await BackgroundTask.getStatusAsync()) ===
    BackgroundTask.BackgroundTaskStatus.Available
  );
}
