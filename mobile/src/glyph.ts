import type { MilestoneChild, RunState, StatusDef } from './core';
import { statusType } from './statuses';
import type { Tone } from './theme';

// Which status glyph a task, a run or a milestone's task draws, Linear
// style: one shape vocabulary for both tasks and runs. Pure, so the mapping
// is tested without a screen; src/ui.tsx draws the shapes.

/** dashed circle, empty circle, half-filled, three-quarter ring, filled
 *  check, red x, amber "needs you", gray x. */
export type GlyphKind =
  | 'backlog'
  | 'todo'
  | 'progress'
  | 'review'
  | 'done'
  | 'failed'
  | 'waiting'
  | 'canceled';

/** A run's glyph by its state. */
export function runGlyph(state: RunState): GlyphKind {
  switch (state) {
    case 'starting':
    case 'working':
    case 'fixing':
    case 'checking':
    case 'reviewing':
      return 'progress';
    case 'waiting':
      return 'waiting';
    case 'ready':
    case 'pr-open':
      return 'review';
    case 'checks-failed':
    case 'failed':
      return 'failed';
    case 'landed':
      return 'done';
    case 'closed':
    case 'stopped':
      return 'canceled';
  }
}

/** A task's glyph by its status's type; `review` reads as review. */
export function taskGlyph(
  status: string,
  statuses: readonly StatusDef[]
): GlyphKind {
  if (status === 'review') return 'review';
  switch (statusType(status, statuses)) {
    case 'unstarted':
      return 'todo';
    case 'started':
      return 'progress';
    case 'completed':
      return 'done';
    case 'canceled':
      return 'canceled';
    case 'triage':
      return 'waiting';
    default:
      return 'backlog';
  }
}

const RUN_STATES: ReadonlySet<string> = new Set<RunState>([
  'starting',
  'working',
  'fixing',
  'waiting',
  'checking',
  'reviewing',
  'checks-failed',
  'ready',
  'pr-open',
  'landed',
  'closed',
  'failed',
  'stopped',
]);

/** A milestone task's glyph: its run's state while it has one going, else
 *  its status read by name (projects name their done states freely). */
export function phaseGlyph(
  child: Pick<MilestoneChild, 'phase' | 'run' | 'status'>
): GlyphKind {
  if (child.phase === 'waiting')
    return child.run === null || child.run === undefined ? 'todo' : 'waiting';
  const phase = child.phase.toLowerCase();
  if (RUN_STATES.has(phase)) return runGlyph(phase as RunState);
  if (/done|complete|landed|merged|shipped/.test(phase)) return 'done';
  if (/cancel|drop|wont/.test(phase)) return 'canceled';
  return taskGlyph(child.status, []);
}

/** The tone a glyph is drawn in. */
export function glyphTone(kind: GlyphKind): Tone {
  switch (kind) {
    case 'progress':
      return 'blue';
    case 'review':
    case 'done':
      return 'green';
    case 'failed':
      return 'red';
    case 'waiting':
      return 'amber';
    default:
      return 'gray';
  }
}

/** "now", "4m", "3h", "2d": a row's trailing time, as short as it reads. */
export function since(ms: number, now = Date.now()): string {
  const minutes = Math.floor(Math.max(0, now - ms) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return `${Math.floor(days / 7)}w`;
}

/** `since` for ISO text; '' for text that is not a time. */
export function sinceIso(iso: string, now = Date.now()): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? '' : since(ms, now);
}

/** The glyph for something waiting on the person, by the core's kind
 *  word (`overseer.attention`): a failure red, a run to review green,
 *  merged done, every ask amber. */
export function waitingGlyph(kind: string): GlyphKind {
  switch (kind) {
    case 'failed':
    case 'checks-failed':
      return 'failed';
    case 'review':
    case 'pr':
    case 'pr-feedback':
    case 'pr-moved':
      return 'review';
    case 'landed':
      return 'done';
    case 'closed':
      return 'canceled';
    default:
      return 'waiting';
  }
}
