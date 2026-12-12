import { useEffect } from 'react';
import { Settings } from 'react-native';

// Timings for measuring the app on a Release build. Off unless the app was
// launched with `-DispatchPerf 1` (simctl launch … -DispatchPerf 1), so it
// costs one check per call otherwise. Each mark logs `DPERF <name> <epoch
// ms>` as an error, the level a Release build still sends to the system log.

const on = (() => {
  try {
    const value: unknown = Settings.get('DispatchPerf');
    return value === 1 || value === '1' || value === true;
  } catch {
    return false;
  }
})();

const seen = new Set<string>();

/** Logs a named moment, once per launch. */
export function mark(name: string): void {
  if (!on || seen.has(name)) return;
  seen.add(name);
  console.error(`DPERF ${name} ${Date.now()}`);
}

/** Marks `name` the first time `ready` is true after a render. */
export function useMark(name: string, ready: boolean): void {
  useEffect(() => {
    if (ready) mark(name);
  }, [name, ready]);
}

/** Counts renders of a component and logs the total every two seconds. */
export function useRenderCount(name: string): void {
  if (!on) return;
  counts.set(name, (counts.get(name) ?? 0) + 1);
}

const counts = new Map<string, number>();
if (on) {
  // Frames the JS thread got to per second, and renders since the last line.
  let frames = 0;
  const tick = () => {
    frames++;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  setInterval(() => {
    const renders = [...counts].map(([k, v]) => `${k}=${v}`).join(',');
    counts.clear();
    console.error(`DPERF fps ${frames / 2} renders ${renders}`);
    frames = 0;
  }, 2000);
}
