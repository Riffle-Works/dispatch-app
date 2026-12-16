// A milestone's Dispatch button, from its `milestone.progress`: whether it can
// dispatch or stop, the wave running and "N running · M queued", and which of
// its tasks are queued. Pure, so `node --test` runs milestone-dispatch.test.mjs.
import type { CoreMethods } from '../../core/methods.gen.ts';

import { LIVE_RUN_STATES } from './run-action.ts';

export type MilestoneProgress = CoreMethods['milestone.progress']['result'];
type Child = MilestoneProgress['children'][number];

export interface MilestoneButton {
  /** Some open task has neither a live run nor a place in the queue. */
  canDispatch: boolean;
  /** Its dispatch is running. */
  canStop: boolean;
  running: number;
  queued: number;
  /** The wave running, counted from 1; null when none is. */
  wave: number | null;
  /** "Wave 2 · 3 running · 1 queued" while its dispatch runs, else null. */
  line: string | null;
}

export const NO_BUTTON: MilestoneButton = { canDispatch: false, canStop: false, running: 0, queued: 0, wave: null, line: null };

/** A child with a live run (`phase` is its latest run's state). */
const isRunning = (c: Child) => !c.done && !!c.run && LIVE_RUN_STATES.has(c.phase);
const isQueued = (c: Child) => !c.done && c.queued && !isRunning(c);

export function milestoneButton(progress: MilestoneProgress | null | undefined): MilestoneButton {
  if (!progress) return NO_BUTTON;
  const kids = progress.children;
  const running = kids.filter(isRunning).length;
  const queued = kids.filter(isQueued).length;
  const canDispatch = kids.some((c) => !c.done && !isRunning(c) && !c.queued);
  const live = progress.dispatch?.state === 'running';
  const at = progress.dispatch?.wave;
  const wave = live && typeof at === 'number' ? at + 1 : null;
  const line = live ? [wave === null ? null : `Wave ${wave}`, `${running} running`, `${queued} queued`].filter(Boolean).join(' · ') : null;
  return { canDispatch, canStop: live, running, queued, wave, line };
}

/** Whether the button shows at all: something to dispatch, or a dispatch to stop. */
export const showsButton = (b: MilestoneButton) => b.canDispatch || b.canStop;

/** The tasks a milestone dispatch holds to start later, across milestones. */
export function queuedTasks(progress: Iterable<MilestoneProgress>): Set<string> {
  const out = new Set<string>();
  for (const p of progress) for (const c of p.children) if (isQueued(c)) out.add(c.id);
  return out;
}

type Dispatched = CoreMethods['milestone.dispatch']['result'];

/** The toast after `milestone.dispatch`: what started and queued, and what refused. */
export function dispatchedReport(r: Dispatched): { ok: boolean; title: string; description?: string } {
  const parts = [`${r.started.length} started`, `${r.queued.length} queued`];
  if (r.failed.length === 0) return { ok: true, title: parts.join(' · ') };
  const why = r.failed.map((t) => `${t.title}: ${t.reason ?? 'refused'}`).join('\n');
  return { ok: false, title: [...parts, `${r.failed.length} failed`].join(' · '), description: why };
}
