// Coalescing bursts of core events into one refetch. Plain timers, so
// `debounce.test.mjs` checks it with node's mock clock.
import { useEffect, useRef } from 'react';

export interface Debounced {
  /** Asks for a run: `wait` ms after the last ask, and at least every `maxWait` ms while asks keep coming. */
  schedule(): void;
  /** Drops a run that was asked for and has not happened. */
  cancel(): void;
}

/** Runs `f` once per burst of `schedule()` calls: after `wait` ms without
 *  one, or `maxWait` ms after the burst's first, whichever is sooner, so a
 *  steady stream of events still refreshes. */
export function debounce(f: () => void, wait: number, maxWait = wait * 8): Debounced {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let since = 0;
  return {
    schedule() {
      const now = Date.now();
      if (timer === null) since = now;
      else clearTimeout(timer);
      timer = setTimeout(
        () => {
          timer = null;
          f();
        },
        Math.max(0, Math.min(wait, since + maxWait - now))
      );
    },
    cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}

/** A `debounce` of the latest `f` for this component, cancelled on unmount. */
export function useDebounced(f: () => void, wait: number, maxWait?: number): Debounced {
  const latest = useRef(f);
  latest.current = f;
  const d = useRef<Debounced | null>(null);
  d.current ??= debounce(() => latest.current(), wait, maxWait);
  useEffect(() => () => d.current?.cancel(), []);
  return d.current;
}
