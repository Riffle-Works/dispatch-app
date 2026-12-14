// Small readers and words for the task page.
import type { Task } from '@/core/store';
import { actorName } from '@/lib/names';

export const field = (t: Task | null | undefined, k: string) => t?.fields[k] as unknown;
export const title = (t: Task) => String(field(t, 'title') ?? t.key ?? 'Untitled');

/** A record's entry as text: a string, `{text}`, or its JSON. */
export const entryText = (e: unknown) =>
  typeof e === 'string'
    ? e
    : typeof (e as { text?: unknown })?.text === 'string'
      ? (e as { text: string }).text
      : JSON.stringify(e);

/** `human:wyat` → `wyat`; an agent by its program, never its session id. */
export const who = (actor?: string | null) => actorName(actor);

/** A short time ago: `now`, `4m ago`, `3h ago`, `2d ago`. */
export function ago(ms?: number | null) {
  if (!ms || !Number.isFinite(ms)) return '';
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'now';
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
}

/** The full time, for a title. */
export const when = (ms?: number | null) => (ms ? new Date(ms).toLocaleString() : '');
