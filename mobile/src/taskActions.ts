import * as Haptics from 'expo-haptics';
import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';

import type { Run } from './core';
import { useRemote } from './remote';

/**
 * Moving a task to a status and starting a run on it, as the board and a
 * task's page do: a haptic either way, and an alert when the Mac says no.
 * `busy` is true while one is on its way; a second tap meanwhile does
 * nothing.
 */
export function useTaskActions() {
  const { client } = useRemote();
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);

  const act = useCallback(
    async <T>(failed: string, call: () => Promise<T>): Promise<T | null> => {
      if (client === null || inFlight.current) return null;
      inFlight.current = true;
      setBusy(true);
      try {
        const out = await call();
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success
        );
        return out;
      } catch (err) {
        void Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Warning
        );
        Alert.alert(failed, err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        inFlight.current = false;
        setBusy(false);
      }
    },
    [client]
  );

  const setStatus = useCallback(
    (project: string, id: string, status: string) =>
      act('Could not move it', () =>
        client === null
          ? Promise.resolve(null)
          : client.call('task.set', { project, id, status })
      ),
    [act, client]
  );

  const start = useCallback(
    (project: string, task: string): Promise<Run | null> =>
      act('Could not start it', () =>
        client === null
          ? Promise.resolve(null)
          : client.call('run.start', { project, task })
      ),
    [act, client]
  );

  return { busy, setStatus, start };
}
