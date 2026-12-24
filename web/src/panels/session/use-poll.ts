import { useEffect, useRef } from 'react';

/** Calls `f` now and every `ms` while `on`, one call in flight at a time. */
export function usePoll(on: boolean, ms: number, f: () => Promise<void>, deps: unknown[]) {
  const ref = useRef(f);
  ref.current = f;
  useEffect(() => {
    if (!on) return;
    let stop = false;
    void (async () => {
      while (!stop) {
        if (!document.hidden) await ref.current().catch(() => {});
        await new Promise((r) => setTimeout(r, ms));
      }
    })();
    return () => {
      stop = true;
    };
  }, [on, ms, ...deps]);
}
