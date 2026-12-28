// What the Linear import says: its phase, each project's count, what came in,
// and what to do when it stops. Plain functions, so `words.test.mjs` runs
// them with node.

/** The core's `linear.importStatus` answer, and its `linear.import.progress`
 *  event's params. Built ahead of the core: see `importer.ts`. */
export type ImportStatus = {
  running: boolean;
  /** Plain words from the core: "Reading issues". */
  phase: string;
  /** Linear's projects, each with its issues so far. */
  projects: { id: string; name: string; done: number; total: number | null }[];
  issues: { done: number; total: number | null };
  startedAtMs: number | null;
  finishedAtMs: number | null;
  cancelled: boolean;
  error: string | null;
};

const n = (x: number) => x.toLocaleString('en-US');
export const plural = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;

/** "120 of 480", or "120" while the total is not known. */
export function countLine(done: number, total: number | null): string {
  return total === null ? n(done) : `${n(Math.min(done, total))} of ${n(total)}`;
}

/** 0–100 for a bar, or null for one that only moves. */
export function percent(done: number, total: number | null): number | null {
  if (total === null) return null;
  if (total === 0) return 100;
  return Math.round((Math.min(done, total) / total) * 100);
}

/** The core's `linear.import.progress` event and `linear.import.status`
 *  entry: one count for the phase it is in, not per Linear project. */
type CoreProgress = {
  project?: string;
  phase?: string;
  done?: number;
  total?: number | null;
  errors?: string[];
  cancelling?: boolean;
  startedAtMs?: number | null;
  finishedAtMs?: number | null;
};

const PHASE_WORDS: Record<string, string> = {
  queued: 'Waiting its turn',
  reading: 'Reading Linear',
  saving: 'Saving to the board',
  pairing: 'Pairing issues with tasks',
  done: 'Done.',
  failed: 'The import stopped.',
  cancelled: 'Cancelled.',
};

/** What the core says about an import, in the shape this window shows.
 *  Takes either shape, so a core that already speaks `ImportStatus` works
 *  too; anything missing reads as nothing yet, never as a crash. */
export function fromCore(raw: unknown): ImportStatus {
  const p = (raw ?? {}) as Partial<ImportStatus> & CoreProgress;
  if (Array.isArray(p.projects) && p.issues && typeof p.issues === 'object') return p as ImportStatus;
  const phase = typeof p.phase === 'string' ? p.phase : '';
  const over = phase === 'done' || phase === 'failed' || phase === 'cancelled';
  return {
    running: !over,
    phase: PHASE_WORDS[phase] ?? phase,
    projects: [],
    issues: { done: typeof p.done === 'number' ? p.done : 0, total: typeof p.total === 'number' ? p.total : null },
    startedAtMs: p.startedAtMs ?? null,
    finishedAtMs: p.finishedAtMs ?? null,
    cancelled: phase === 'cancelled',
    error: Array.isArray(p.errors) && p.errors.length ? p.errors[0] : null,
  };
}

/** The heading while it runs: the core's phase, or a plain default. */
export function phaseLine(status: ImportStatus | null): string {
  const p = status?.phase?.trim();
  if (p) return p.endsWith('…') || p.endsWith('.') ? p : `${p}…`;
  return 'Bringing your Linear issues in…';
}

/** What came in, for the done line: "480 issues from 3 projects". `issues`
 *  is new issues; `projects` the Linear projects they came from (0 when
 *  unknown); `already` the ones that were here before; `initiatives` the new
 *  initiatives. */
export function cameIn(issues: number, projects: number, already = 0, initiatives = 0): string {
  if (initiatives > 0) {
    const goals = plural(initiatives, 'initiative');
    if (issues > 0) return `${plural(issues, 'issue')} and ${goals} came in.`;
    return already > 0 ? `${goals} came in. All ${plural(already, 'issue')} were already here.` : `${goals} came in.`;
  }
  if (issues === 0)
    return already > 0
      ? `Nothing new. All ${plural(already, 'issue')} were already here.`
      : 'Nothing came in. This Linear team has no open issues.';
  const from = projects > 0 ? ` from ${plural(projects, 'project')}` : '';
  return `${plural(issues, 'issue')}${from} came in.`;
}

/** The initiatives an import left in Linear, or null: "2 initiatives stayed in
 *  Linear, since only other teams work on them: Growth, Hiring." */
export function leftThere(names: readonly string[]): string | null {
  if (!names.length) return null;
  const shown = names.slice(0, 3).join(', ');
  const more = names.length > 3 ? ` and ${n(names.length - 3)} more` : '';
  return `${plural(names.length, 'initiative')} stayed in Linear, since only other teams work on ${names.length === 1 ? 'it' : 'them'}: ${shown}${more}.`;
}

/** What a stopped import tells the person to do, and the one button that does it. */
export type Advice = { say: string; action: 'signIn' | 'settings' | 'retry' };

/** Turns the core's error into what to do next. */
export function advice(error: string): Advice {
  const e = error.toLowerCase();
  if (/sign(ed)? ?in|signed out|unauthori[sz]ed|\b401\b|token (expired|revoked)|revoked/.test(e))
    return { say: 'Linear signed you out. Sign in again, then import.', action: 'signIn' };
  if (/rate.?limit|too many requests|\b429\b/.test(e))
    return {
      say: 'Linear is limiting requests. Wait a minute, then import again. Nothing comes in twice.',
      action: 'retry',
    };
  if (/not connected|no (linear )?connection|connect .*team|no team/.test(e))
    return { say: 'This project isn’t connected to a Linear team. Connect it in Settings › Linear.', action: 'settings' };
  if (/no core|core is not|not running|connection refused|socket/.test(e))
    return { say: 'Dispatch lost its core. Wait for it to come back, then import again.', action: 'retry' };
  if (/network|timed? ?out|offline|dns|could not reach|unreachable/.test(e))
    return { say: 'Dispatch couldn’t reach Linear. Check your connection, then import again.', action: 'retry' };
  const why = error.trim().replace(/\.$/, '');
  return { say: `The import stopped: ${why}. Import again to finish. Nothing comes in twice.`, action: 'retry' };
}

/** Whether a call failed because the core (or this window's copy of its
 *  methods) has no such method: the import's status and cancel are newer
 *  than some cores. */
export function isMissingMethod(error: string): boolean {
  return /no method|method not found|unknown method|-32601/i.test(error);
}

/** Whether the import ended because the person cancelled it. */
export const isCancelled = (error: string) => /cancel/i.test(error);
