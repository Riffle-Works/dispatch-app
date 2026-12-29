// The morning brief (`Line.refs.brief`, written by the core) as the window
// shows it: which of what it named still waits, what is left out, and its
// times. Pure, for node --test; `BriefCard.tsx` draws it.
import type { Line } from '@/core/store';

export type Brief = NonNullable<NonNullable<Line['refs']>['brief']>;
export type Section = Brief['sections'][number];
export type BriefEntry = Section['entries'][number];

/** What to call it: one asked for at three in the afternoon is no morning's. */
export const briefTitle = (b: { byHand?: boolean }) => (b.byHand ? 'Brief' : 'Morning brief');

/** Whether what an entry named has been dealt with since: it waited on the
 *  person then (it carries the item), and waits no more. A brief is a record
 *  of its morning, so the row stays and only fades. */
export function settled(e: Pick<BriefEntry, 'item'>, waiting: ReadonlySet<string>): boolean {
  return e.item !== null && e.item !== undefined && !waiting.has(e.item);
}

/** How many a section counts beyond what it lists. */
export const unlisted = (s: Pick<Section, 'total' | 'entries'>) => Math.max(0, s.total - s.entries.length);

/** Whether to name projects: only when the brief is about more than one. */
export function severalProjects(b: Pick<Brief, 'sections'>): boolean {
  const seen = new Set(b.sections.flatMap((s) => s.entries.map((e) => e.project ?? null)));
  return seen.size > 1;
}

/** `08:00` as this person's clock says it: `8:00 AM`. */
export function clockWords(at: string, locale?: string): string {
  const [h, m] = at.split(':').map(Number);
  return new Date(2026, 0, 1, h, m).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
}

/** The times Settings offers: each half hour of the morning, and the one
 *  chosen, wherever it is (`overseer brief set --at` takes any). */
export function timesWith(at: string): string[] {
  const out = [];
  for (let m = 5 * 60; m <= 12 * 60; m += 30)
    out.push(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
  return out.includes(at) ? out : [...out, at].sort();
}

/** How late news of a brief may be told outside the window. */
const NEWS_MS = 10 * 60_000;

/** The notification a new line of the Overseer's calls for, when it is a
 *  brief that just came. An old one read again is not news. */
export function briefAlert(
  line: { role?: string; atMs?: number; refs?: { brief?: { headline: string; byHand?: boolean } | null } | null } | undefined,
  now: number
): { title: string; body: string } | null {
  const brief = line?.refs?.brief;
  if (line?.role !== 'brief' || !brief || now - (line.atMs ?? 0) > NEWS_MS) return null;
  return { title: briefTitle(brief), body: brief.headline };
}
