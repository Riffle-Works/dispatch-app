// The Tasks pane's small rules. Pure, so `tasks.test.mjs` runs on Node.

type T = { state: string; startedAt?: string | null; endedAt?: string | null };

/** A task's state as a session dot: running works, failed errs, the rest end. */
export function dotState(state: string): 'working' | 'error' | 'done' | 'ended' {
  return state === 'running' ? 'working' : state === 'failed' ? 'error' : state === 'completed' ? 'done' : 'ended';
}

/** How long it ran (ended) or has run (running): `40s`, `3m`, `2h`. */
export function age(t: T, now = Date.now()): string {
  const start = t.startedAt ? Date.parse(t.startedAt) : NaN;
  if (Number.isNaN(start)) return '';
  const end = t.endedAt ? Date.parse(t.endedAt) : now;
  const s = Math.max(0, Math.round(((Number.isNaN(end) ? now : end) - start) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)}m` : `${Math.round(s / 3600)}h`;
}
