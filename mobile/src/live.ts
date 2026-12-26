import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';

import { store } from './cache';
import type { CoreEvent } from './core';
import { useRemote } from './remote';
import type { CoreClient } from './rpc';

export interface Live<T> {
  /** The latest answer, or the last launch's until the first one lands. */
  data: T | undefined;
  error: string | null;
  /** True only while a pull to refresh waits, so background reads never
   *  spin the list. */
  refreshing: boolean;
  refresh: () => Promise<void>;
}

export interface LiveOptions<T> {
  /** Only events this accepts lead to a read. */
  when?: (event: CoreEvent) => boolean;
  /** Applies an event to the data without a read; undefined when it cannot,
   *  and a read follows. */
  apply?: (data: T, event: CoreEvent) => T | undefined;
}

/** The store key of a query on the Mac in use: each Mac's data is its own. */
export function useStoreKey(name: string): string {
  const { paired } = useRemote();
  return `${paired?.daemonId ?? 'none'}/${name}`;
}

/** What the store keeps under `name` for the Mac in use, as it changes. */
export function useStored<T>(name: string): T | undefined {
  const key = useStoreKey(name);
  return useSyncExternalStore(
    useCallback(
      (onChange: () => void) => store.subscribe(key, onChange),
      [key]
    ),
    () => store.get<T>(key)
  );
}

/**
 * One query of the core's, kept in the shared store under `name`: every
 * screen that names it shares the answer and the request in flight, and the
 * last answer draws at once on the next launch. Read again when the link
 * becomes ready, when the core dropped events, and when one of `events`
 * happens; with `apply`, an event that carries what changed updates the data
 * in place instead.
 */
export function useLive<T>(
  name: string,
  load: (client: CoreClient) => Promise<T>,
  events: readonly string[],
  options: LiveOptions<T> = {}
): Live<T> {
  const { client, status, missed, subscribe } = useRemote();
  const key = useStoreKey(name);
  const data = useStored<T>(name);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const loadRef = useRef(load);
  loadRef.current = load;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);

  const read = useCallback(async () => {
    if (client === null) return;
    try {
      await store.load(key, () => loadRef.current(client), missed);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [client, key, missed]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await read();
    } finally {
      setRefreshing(false);
    }
  }, [read]);

  const ready = status.kind === 'ready';
  useEffect(() => {
    if (ready) void read();
  }, [ready, read]);

  const eventKey = events.join(',');
  useEffect(() => {
    const wanted = new Set(eventKey.split(','));
    const off = subscribe((event) => {
      if (!wanted.has(event.type)) return;
      const { when, apply } = optionsRef.current;
      if (when !== undefined && !when(event)) return;
      if (apply !== undefined && store.update<T>(key, (d) => apply(d, event)))
        return;
      if (pending.current !== null) return;
      // A burst of events collapses into one read.
      pending.current = setTimeout(() => {
        pending.current = null;
        void read();
      }, 250);
    });
    return () => {
      off();
      if (pending.current !== null) clearTimeout(pending.current);
      pending.current = null;
    };
  }, [eventKey, key, read, subscribe]);

  return { data, error, refreshing, refresh };
}
