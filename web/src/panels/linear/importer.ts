// The Linear import, kept outside React so it runs on whatever page the
// person moves to: Tasks, the Linear import panel and Settings › Linear all
// read it, and none of them waits on it.
//
// Each project's `linear.import` is one core call that answers when the
// import ends. While it runs, its progress comes from `linear.import.status`
// (asked every POLL ms) and the `linear.import.progress` event, and
// `linear.import.cancel` stops it. The core reports one count for the phase
// it is in; `fromCore` (in `words.ts`) turns that into what this window
// shows, so a field it lacks reads as nothing yet, never as a crash. The
// three are called by name: a core without them shows the phase without
// counts and offers no Cancel.
import { invoke } from '@tauri-apps/api/core';
import { useSyncExternalStore } from 'react';

import type { CoreMethods } from '@/core/methods.gen';
import { call, onCoreEvent } from '@/core/store';
import { nextFrame } from '@/core/batch';
import { why } from '@/panels/settings/parts';
import { show } from '@/shell/nav';
import { toast } from 'sonner';

import { cameIn, fromCore, type ImportStatus, isCancelled, isMissingMethod, leftThere } from './words';

type Result = CoreMethods['linear.import']['result'];

export type JobState = 'waiting' | 'running' | 'done' | 'failed' | 'cancelled';

export type Job = {
  /** The Dispatch project it imports into. */
  project: string;
  name: string;
  state: JobState;
  status: ImportStatus | null;
  /** When done: issues new and already here, the Linear projects they came from, and new initiatives. */
  came: { issues: number; already: number; projects: number; initiatives: number } | null;
  /** When done: what did not come over, in the core's words. */
  problems: string[];
  /** When done: initiatives left in Linear, which only other teams work on. */
  others: string[];
  error: string | null;
};

export type Import = {
  jobs: Job[];
  /** Whether this core answers `linear.import.status`: null until asked. */
  tracked: boolean | null;
  cancelling: boolean;
  /** Where it was started, so the end can open Tasks there. */
  from: 'tasks' | 'panel' | 'settings';
};

const POLL = 500;

let current: Import | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => (subs.add(f), () => void subs.delete(f));

// Progress lands at most once per frame, however often the core reports.
let dirty = false;
const update = (next: Import | null) => {
  current = next;
  if (dirty) return;
  dirty = true;
  nextFrame(() => {
    dirty = false;
    emit();
  });
};
const patchJob = (project: string, patch: Partial<Job>) => {
  if (!current) return;
  update({ ...current, jobs: current.jobs.map((j) => (j.project === project ? { ...j, ...patch } : j)) });
};

/** The import in progress or last finished, for React. */
export const useImport = () => useSyncExternalStore(subscribe, () => current);
export const importNow = () => current;
export const isRunning = (i: Import | null) => !!i && i.jobs.some((j) => j.state === 'waiting' || j.state === 'running');

/** A method this window may not know yet, called by name. */
async function callByName<T>(method: string, params: Record<string, unknown>): Promise<T> {
  return invoke<T>('call', { method, params });
}

/** Asks the core how a project's import goes, unless it can't say. */
async function poll(project: string) {
  if (current?.tracked === false) return;
  try {
    // `{imports: [...]}` from `linear.import.status`; an older core's
    // `linear.importStatus` answered the one status itself.
    const said = await callByName<{ imports?: unknown[] }>('linear.import.status', { project });
    const mine = Array.isArray(said?.imports)
      ? said.imports.find((x) => (x as { project?: string })?.project === project)
      : said;
    if (current && current.tracked !== true) update({ ...current, tracked: true });
    const j = current?.jobs.find((x) => x.project === project);
    if (mine && j?.state === 'running') patchJob(project, { status: fromCore(mine) });
  } catch (e) {
    if (current && isMissingMethod(why(e))) update({ ...current, tracked: false });
  }
}

// The core's progress events, for whichever job they name.
let unlisten: (() => void) | null = null;
function listen() {
  unlisten ??= onCoreEvent(['linear.import.progress'], (e) => {
    const project = (e.params as { project?: string } | null)?.project;
    const j = current?.jobs.find((x) => x.project === project);
    if (project && j?.state === 'running') {
      if (current && current.tracked !== true) update({ ...current, tracked: true });
      patchJob(project, { status: fromCore(e.params) });
    }
  });
}

function cameFrom(r: Result, status: ImportStatus | null): Job['came'] {
  const issues = r.counts.issues;
  return {
    issues: issues?.planned ?? r.sync.createdLocal,
    already: issues?.present ?? 0,
    // Linear's projects as the import counted them; the last progress
    // report can be a beat behind the end.
    projects: r.counts.projects?.linear ?? status?.projects.length ?? 0,
    initiatives: r.counts.initiatives?.planned ?? 0,
  };
}

async function runOne(project: string) {
  patchJob(project, { state: 'running' });
  const timer = setInterval(() => void poll(project), POLL);
  void poll(project);
  try {
    const r = await call('linear.import', { project });
    const j = current?.jobs.find((x) => x.project === project);
    patchJob(project, {
      state: 'done',
      came: cameFrom(r, j?.status ?? null),
      problems: [...new Set([...r.applied.errors, ...r.sync.errors])],
      others: r.othersInitiatives ?? [],
    });
  } catch (e) {
    const said = why(e);
    patchJob(project, current?.cancelling || isCancelled(said) ? { state: 'cancelled' } : { state: 'failed', error: said });
  } finally {
    clearInterval(timer);
  }
}

/** Imports each project from its Linear team, one after another (one team's
 *  rate limit is shared). Refused while an import runs. */
export async function startImport(projects: { id: string; name: string }[], from: Import['from']) {
  if (isRunning(current) || !projects.length) return;
  listen();
  update({
    jobs: projects.map((p) => ({ project: p.id, name: p.name, state: 'waiting', status: null, came: null, problems: [], others: [], error: null })),
    tracked: current?.tracked ?? null,
    cancelling: false,
    from,
  });
  for (const p of projects) {
    if (current?.cancelling) {
      patchJob(p.id, { state: 'cancelled' });
      continue;
    }
    await runOne(p.id);
  }
  if (!current) return;
  update({ ...current, cancelling: false });
  finished(current);
}

/** A finish opens what came in. Started from Tasks, the list fills in
 *  where the person is; from the import page, it moves to Tasks; from
 *  Settings, a toast says so instead of moving the page. */
function finished(i: Import) {
  if (!i.jobs.every((j) => j.state === 'done') || i.from === 'tasks') return;
  const args = i.jobs.length === 1 ? { project: i.jobs[0].project } : {};
  // The import page stays when it has something left to say.
  const quiet = i.jobs.every((j) => !j.problems.length && !j.others.length);
  if (i.from === 'panel') return quiet ? show('issues', args) : undefined;
  const t = totals(i);
  const said = cameIn(t.issues, t.projects, t.already, t.initiatives);
  const problems = i.jobs.flatMap((j) => j.problems);
  if (problems.length)
    toast.error(`${said} Some of it did not come over.`, {
      description: problems[0],
      action: { label: 'Details', onClick: () => show('linear') },
    });
  else
    toast.success(said, {
      description: leftThere(i.jobs.flatMap((j) => j.others)) ?? undefined,
      action: { label: 'Open issues', onClick: () => show('issues', args) },
    });
}

/** Stops the import: the running project's core call, and the ones waiting.
 *  What came in stays. Returns what went wrong, if anything. */
export async function cancelImport(): Promise<string | null> {
  if (!current || !isRunning(current)) return null;
  update({ ...current, cancelling: true });
  const running = current.jobs.find((j) => j.state === 'running');
  if (!running) return null;
  try {
    await callByName('linear.import.cancel', { project: running.project });
    return null;
  } catch (e) {
    if (current) update({ ...current, cancelling: false });
    return isMissingMethod(why(e)) ? 'This version of Dispatch can’t stop an import. It finishes by itself.' : why(e);
  }
}

/** Forgets a finished import, so its last words leave the page. */
export function dismissImport() {
  if (!isRunning(current)) update(null);
}

/** Totals over every job, for one line. */
export function totals(i: Import) {
  let done = 0;
  let total: number | null = 0;
  let issues = 0;
  let already = 0;
  let projects = 0;
  let initiatives = 0;
  for (const j of i.jobs) {
    done += j.status?.issues.done ?? 0;
    const t = j.status?.issues.total ?? null;
    total = total === null || t === null ? null : total + t;
    issues += j.came?.issues ?? 0;
    already += j.came?.already ?? 0;
    projects += j.came?.projects ?? 0;
    initiatives += j.came?.initiatives ?? 0;
  }
  return { done, total, issues, already, projects, initiatives };
}
