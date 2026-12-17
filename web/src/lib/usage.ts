// What the app says when an agent ran out of usage: `Out of usage. Resets
// 4 PM.` Pure (no imports), so `node --test` runs usage.test.mjs.

/** When a limit resets and when the core tries again by itself (`Run.failure`, `outOfUsage`). */
export interface Limit {
  resetsAtMs?: number | null;
  retryAtMs?: number | null;
}

const DAY = 86_400_000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const midnight = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};

/** A time as a clock says it, in this Mac's zone: `4 PM`, `9:30 AM`, `tomorrow 4 PM`, `Mon 4 PM`, `Dec 21 4 PM`. */
export function clock(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const h = d.getHours();
  const m = d.getMinutes();
  const time = `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
  const days = Math.round((midnight(ms) - midnight(now)) / DAY);
  if (days === 0) return time;
  if (days === 1) return `tomorrow ${time}`;
  if (days > 1 && days < 7) return `${WEEKDAYS[d.getDay()]} ${time}`;
  return `${MONTHS[d.getMonth()]} ${d.getDate()} ${time}`;
}

/** `Resets 4 PM.`, `Resets 4 PM. Tries again then.`, or null with no time. */
export function resetsWords(l: Limit | null | undefined, now = Date.now()): string | null {
  const at = l?.resetsAtMs;
  if (typeof at !== 'number') return null;
  if (at <= now) return `Reset ${clock(at, now)}.`;
  const retry = typeof l?.retryAtMs === 'number' && l.retryAtMs > now;
  return `Resets ${clock(at, now)}.${retry ? ' Tries again then.' : ''}`;
}

/** `Out of usage. Resets 4 PM.` */
export function outOfUsageWords(l: Limit | null | undefined, now = Date.now()): string {
  const resets = resetsWords(l, now);
  return resets ? `Out of usage. ${resets}` : 'Out of usage.';
}

/** Whether a run stopped because its agent ran out of usage: `run.retry` resumes it. */
export const isOutOfUsage = (r: { state: string; failure?: { kind: string } | null }): boolean =>
  r.state === 'failed' && r.failure?.kind === 'usage-limit';
