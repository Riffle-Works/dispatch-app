// A run's security pass (`run.security`, `security` on each run), as the app
// shows it: findings worst first, how many put the run in Needs you, which
// tasks still have open findings, and where a finding's line sits in the diff.
// Relative imports only, so `node --test` runs it.

export interface Finding {
  severity: string;
  category?: string | null;
  title: string;
  file: string;
  line: number;
  why: string;
  fix: string;
}

export interface Pass {
  status: string;
  findings: Finding[];
}

type RunLike = { id: string; project: string; task: string; state: string; updatedAtMs: number; security?: Pass | null };

const RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const rank = (s: string) => RANK[s] ?? 4;

/** Whether a finding puts its run in Needs you, as the core counts it. */
export const isHigh = (f: Pick<Finding, 'severity'>) => rank(f.severity) <= 1;

/** Findings worst first; equal ones keep the reviewer's order. */
export const bySeverity = <T extends Pick<Finding, 'severity'>>(findings: readonly T[]): T[] =>
  [...findings].sort((a, b) => rank(a.severity) - rank(b.severity));

/** High and critical findings of a finished pass: what Needs you counts. */
export const highCount = (p: Pass | null | undefined): number =>
  p?.status === 'done' ? p.findings.filter(isHigh).length : 0;

/** `3 security issues`. */
export const issuesLabel = (n: number) => `${n} security issue${n === 1 ? '' : 's'}`;

/** Runs whose code is in, or never will be: their findings are closed. */
const SETTLED: ReadonlySet<string> = new Set(['landed', 'merged', 'closed', 'canceled', 'dropped']);

/** A run's open findings: a finished pass's, while the run can still change. */
export const openCount = (r: Pick<RunLike, 'state' | 'security'>): number =>
  r.security?.status === 'done' && !SETTLED.has(r.state) ? r.security.findings.length : 0;

export interface TaskFindings {
  run: string;
  count: number;
  high: number;
}

/** Each task whose newest run has open findings, by `project/task`. */
export function taskFindings(runs: readonly RunLike[]): Map<string, TaskFindings> {
  const newest = new Map<string, RunLike>();
  for (const r of runs) {
    const k = `${r.project}/${r.task}`;
    const had = newest.get(k);
    if (!had || r.updatedAtMs > had.updatedAtMs) newest.set(k, r);
  }
  const out = new Map<string, TaskFindings>();
  for (const [k, r] of newest) {
    const count = openCount(r);
    if (count > 0) out.set(k, { run: r.id, count, high: highCount(r.security) });
  }
  return out;
}

/** Whether two `taskFindings` maps say the same. */
export function sameFindings(a: ReadonlyMap<string, TaskFindings>, b: ReadonlyMap<string, TaskFindings>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    const w = b.get(k);
    if (!w || w.run !== v.run || w.count !== v.count || w.high !== v.high) return false;
  }
  return true;
}

type Hunk = { header?: string; lines?: { kind: string }[] };

/** Where line `n` of the changed file shows in its hunks, or null when no
 *  hunk shows it. A hunk's header (`@@ -a,b +c,d @@`) gives its first line. */
export function lineAt(hunks: readonly Hunk[], n: number): { hunk: number; line: number } | null {
  for (let h = 0; h < hunks.length; h++) {
    const start = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(hunks[h].header ?? '');
    if (!start) continue;
    let at = Number(start[1]);
    const lines = hunks[h].lines ?? [];
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].kind === 'remove') continue;
      if (at === n) return { hunk: h, line: i };
      at++;
    }
  }
  return null;
}
