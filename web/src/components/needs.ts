// Which tasks wait on the person at this screen, and for what: Coming in's own
// items (`overseer.attention`) told by task, so a task's mark and Coming in
// never disagree. A teammate's agent answers to its own person: those say who.
// Pure, for node --test.

import { KIND_LABEL } from '../lib/names.ts';
import { sameJson } from '../lib/same.ts';
import { type AskItem, askView } from './asks.ts';

/** The parts of a waiting item these rules read. */
export type NeedItem = AskItem & {
  item: string;
  project?: string | null;
  task?: string | null;
  run?: string | null;
  atMs: number;
};

/** The parts of its run they read. */
export interface NeedRun {
  id: string;
  state: string;
  /** Why it is in that state, in the core's words. */
  reason?: string | null;
  checks?: readonly { name: string; ok: boolean }[] | null;
  pr?: { number: number; ci?: string | null } | null;
}

/** What a task waits on its person for, in the few words a row has room for. */
export interface Need {
  kind: string;
  /** The run it is about, when there is one. */
  run: string | null;
  /** The kind, as Coming in names it: `Question`, `Checks failed`. */
  label: string;
  /** What is asked, or which one: the question, the command, the check. */
  detail: string | null;
  /** Since when it waits. */
  atMs: number;
  /** How many more things about the task wait. */
  more: number;
}

/** Most pressing first: what stops an agent, what went wrong, then finished work. */
const ORDER = [
  'gate',
  'question',
  'usage-limit',
  'interrupted',
  'checks-failed',
  'unfinished',
  'failed',
  'milestone-task',
  'security',
  'review',
  'pr',
  'closed',
];
const rank = (kind: string) => {
  const i = ORDER.indexOf(kind);
  return i < 0 ? ORDER.length : i;
};

/** What a run leaves behind: while an agent is at work on it again, nobody waits. */
const LEFT_BY_A_RUN: ReadonlySet<string> = new Set(['pr', 'security', 'review', 'checks-failed', 'unfinished']);
const AT_WORK: ReadonlySet<string> = new Set(['starting', 'working', 'fixing', 'checking', 'browsing', 'reviewing']);

/** Whether an item has something for the person to decide. News that can only
 *  be dismissed (it merged) stays in Coming in and marks no task. */
export function decides(it: NeedItem, run?: Pick<NeedRun, 'state'> | null): boolean {
  if (!it.choices.some((c) => c !== 'dismiss')) return false;
  return !(run && LEFT_BY_A_RUN.has(it.kind) && AT_WORK.has(run.state));
}

/** The words after the label, null when the label says it all. */
function detailOf(it: NeedItem, run?: NeedRun | null): string | null {
  switch (it.kind) {
    case 'gate':
    case 'question': {
      const v = askView(it);
      // A command says more than "Run a command?".
      return v.code && it.asked?.tool === 'Bash' && v.line ? v.line : v.title;
    }
    case 'checks-failed':
      return run?.checks?.find((c) => !c.ok)?.name ?? null;
    case 'failed':
      return run?.reason?.trim() || null;
    case 'pr': {
      const ci = run?.pr?.ci;
      return ci === 'failure' ? 'CI failed' : ci === 'pending' ? 'CI still running' : 'to review';
    }
    default:
      return null;
  }
}

/** Why a run stopped, for its answers' card; null for what needs no why. */
export const whyOf = (it: Pick<NeedItem, 'kind'>, run?: NeedRun | null): string | null =>
  it.kind === 'failed' || it.kind === 'checks-failed' || it.kind === 'unfinished' ? (run?.reason?.trim() || null) : null;

/** The items that wait on the person about one task, most pressing first, then longest waiting. */
export function needsOf<T extends NeedItem>(
  items: readonly T[],
  runs: readonly NeedRun[],
  t: { project: string; id: string; key?: string | null }
): T[] {
  const mine = items.filter((it) => it.project === t.project && !!it.task && (it.task === t.id || it.task === t.key));
  if (mine.length === 0) return mine;
  const byId = new Map(runs.map((r) => [r.id, r]));
  return mine.filter((it) => decides(it, it.run ? byId.get(it.run) : null)).sort(pressing);
}

const pressing = (a: NeedItem, b: NeedItem) => rank(a.kind) - rank(b.kind) || a.atMs - b.atMs;

/** Each task that waits on the person, by `project/task` as the item names it
 *  (its id or its key), and what for. */
export function needsYou(items: readonly NeedItem[], runs: readonly NeedRun[]): Map<string, Need> {
  const byTask = new Map<string, NeedItem[]>();
  const byId = items.length > 0 ? new Map(runs.map((r) => [r.id, r])) : new Map<string, NeedRun>();
  const runOf = (it: NeedItem) => (it.run ? byId.get(it.run) : null);
  for (const it of items) {
    if (!it.project || !it.task || !decides(it, runOf(it))) continue;
    const k = `${it.project}/${it.task}`;
    const had = byTask.get(k);
    if (had) had.push(it);
    else byTask.set(k, [it]);
  }
  const out = new Map<string, Need>();
  for (const [k, list] of byTask) {
    const [it] = list.sort(pressing);
    out.set(k, {
      kind: it.kind,
      run: it.run ?? null,
      label: KIND_LABEL[it.kind] ?? 'Needs you',
      detail: detailOf(it, runOf(it)),
      atMs: it.atMs,
      more: list.length - 1,
    });
  }
  return out;
}

/** Whether two maps say the same of the same tasks. */
export function sameNeeds(a: ReadonlyMap<string, unknown>, b: ReadonlyMap<string, unknown>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) if (!b.has(k) || !sameJson(v, b.get(k))) return false;
  return true;
}

/** A teammate's session, as the core lists it. */
export interface TheirSession {
  task?: string | null;
  state?: string | null;
  who?: string | null;
}

/** Tasks whose teammate's agent waits on that teammate, by task id: who. */
export function waitsOnThem(sessions: readonly TheirSession[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of sessions) if (s.task && s.state === 'blocked') out.set(s.task, s.who || 'a teammate');
  return out;
}
