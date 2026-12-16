// The dependency chart's words, shared by its nodes, its inspector and its
// legend (the old chart's chartTones.ts). Colour comes through `data-state` /
// `data-health` in chart.module.css, onto the app's state tokens: amber for
// what waits on you, red for failures, the progress hue for work moving, green
// for review, teal for landing, grey for what is idle or done.
import type { ChartState, ContainerStatus } from './model';

/** A card's health as a word. */
export const HEALTH: Record<ContainerStatus['health'], string> = {
  attention: 'Attention',
  moving: 'Moving',
  idle: 'Idle',
  finished: 'Finished',
};

/** The four urgent counts on a card, in the top bar's glyphs. */
export const CELLS = [
  { key: 'asks', glyph: '●', tone: 'need-you', label: 'asks' },
  { key: 'failed', glyph: '✕', tone: 'failed', label: 'failed' },
  { key: 'working', glyph: '◐', tone: 'working', label: 'working' },
  { key: 'review', glyph: '◇', tone: 'review', label: 'in review' },
] as const satisfies readonly { key: keyof ContainerStatus; glyph: string; tone: ChartState; label: string }[];

/** How each task state reads on the chart. Ready keeps no hue (a heavier neutral ring says it
 * can start); blocked and draft are quiet; landed is dashed and quiet. */
export const CHART_STATE: Record<ChartState, string> = {
  'need-you': 'Needs you',
  failed: 'Failed',
  working: 'Working',
  queued: 'Queued',
  review: 'In review',
  landing: 'Landing',
  ready: 'Ready',
  blocked: 'Blocked',
  draft: 'Draft',
  landed: 'Landed',
};

/** The legend's order: what needs a look first, then what moves, then the rest. */
export const STATE_ORDER: readonly ChartState[] = [
  'need-you',
  'failed',
  'working',
  'queued',
  'review',
  'landing',
  'ready',
  'blocked',
  'draft',
  'landed',
];

/** A date as "Nov 5", or the raw string when it does not parse. */
export function shortDate(iso: string): string {
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

/** "a" or "an" before a word ("an initiative"). */
export const article = (word: string): string => ('aeiou'.includes(word.charAt(0).toLowerCase()) ? 'an' : 'a');

/** "milestone" → "Milestone". */
export const capital = (word: string): string => word.charAt(0).toUpperCase() + word.slice(1);
