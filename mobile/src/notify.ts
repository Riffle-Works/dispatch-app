import type { Attention, MorningBrief, Run, Waiting } from './core';
import { decisionCard } from './decisions';
import { securityIssues } from './runs';
import type { NotifyKinds } from './prefs';

// What turns "something changed on the Mac" into a notification on this
// phone. Pure, so the rules are tested without a device.
//
// Each look reads what waits on the person (`overseer.attention`) and the
// runs (`run.list`), and turns them into news, each with a key that names
// the thing itself. The phone keeps the keys it saw last time, per Mac;
// only a key it did not see then is new. A run that failed shows up both as
// an attention item and as a run, and both map to one key, so it buzzes
// once. The first look at a Mac only seeds the keys, so pairing or
// reinstalling never announces everything already waiting.

export type NewsKind = keyof NotifyKinds;

export interface News {
  /** Names the thing, so the same thing is never news twice. */
  key: string;
  kind: NewsKind;
  /** A short title, in the card's own words (never what a tool was given:
   *  this shows on the lock screen). */
  title: string;
  run: string | null;
  project: string | null;
  task: string | null;
}

/** What a look decided: what to announce, what to remember, the badge. */
export interface Look {
  news: News[];
  seen: string[];
  badge: number;
}

const FAILED_ITEMS = new Set(['failed', 'checks-failed']);
const READY_ITEMS = new Set(['review', 'pr']);

/** One attention item as news; a security item counts its run's issues. */
function itemNews(item: Waiting, runs: readonly Run[]): News {
  const flagged = item.kind === 'security' ? runs.find((r) => r.id === item.run) : undefined;
  const title = decisionCard(item, null, flagged ? securityIssues(flagged) : 0).title;
  const run = item.run ?? null;
  const base = {
    title,
    run,
    project: item.project ?? null,
    task: item.task ?? null,
  };
  if (FAILED_ITEMS.has(item.kind))
    return { ...base, key: `run-failed:${run ?? item.item}`, kind: 'failed' };
  if (READY_ITEMS.has(item.kind))
    return { ...base, key: `run-ready:${run ?? item.item}`, kind: 'ready' };
  return { ...base, key: `wait:${item.kind}:${item.item}`, kind: 'waiting' };
}

/** One run as news, or null when its state is not. */
function runNews(run: Run): News | null {
  const base = { run: run.id, project: run.project, task: run.task };
  switch (run.state) {
    case 'failed':
      return {
        ...base,
        key: `run-failed:${run.id}`,
        kind: 'failed',
        title: 'Run failed',
      };
    case 'checks-failed':
      return {
        ...base,
        key: `run-failed:${run.id}`,
        kind: 'failed',
        title: 'Checks failed',
      };
    case 'ready':
      return {
        ...base,
        key: `run-ready:${run.id}`,
        kind: 'ready',
        title: 'Ready to merge',
      };
    case 'pr-open':
      return {
        ...base,
        key: `run-ready:${run.id}`,
        kind: 'ready',
        title: 'Pull request open',
      };
    default:
      return null;
  }
}

/** Everything on the Mac now that would be news, one per key: attention
 *  items first, as their wording is the core's own. */
export function newsOf(attention: Attention, runs: readonly Run[]): News[] {
  const byKey = new Map<string, News>();
  for (const item of attention.items) {
    const n = itemNews(item, runs);
    if (!byKey.has(n.key)) byKey.set(n.key, n);
  }
  for (const run of runs) {
    const n = runNews(run);
    if (n !== null && !byKey.has(n.key)) byKey.set(n.key, n);
  }
  return [...byKey.values()];
}

/**
 * One look: the news since `seen` (null on the first look at a Mac, which
 * announces nothing), kept to the kinds the person wants. What is
 * remembered is what is there now, so a run that fails, is fixed and fails
 * again is news both times.
 */
export function look(
  seen: readonly string[] | null,
  attention: Attention,
  runs: readonly Run[],
  kinds: NotifyKinds
): Look {
  const now = newsOf(attention, runs);
  const known = new Set(seen ?? []);
  const news =
    seen === null ? [] : now.filter((n) => !known.has(n.key) && kinds[n.kind]);
  return { news, seen: now.map((n) => n.key), badge: attention.items.length };
}

/** One notification as the phone shows it, and where a tap opens. */
export interface PhoneNotification {
  title: string;
  body: string;
  /** An in-app route, such as "/" or "/run/abc". */
  url: string;
}

/**
 * The notification a batch of news becomes: the one thing when there is
 * one, a count when there are several, so three questions in a row buzz
 * once. `titleOf` names a task when the phone knows its title.
 */
export function notificationFor(
  news: readonly News[],
  macName: string,
  titleOf: (project: string, task: string) => string | null = () => null
): PhoneNotification | null {
  const [one] = news;
  if (one === undefined) return null;
  if (news.length === 1) {
    const task =
      one.project === null || one.task === null
        ? null
        : titleOf(one.project, one.task);
    return {
      title: one.title,
      body: task ?? macName,
      url:
        one.kind === 'waiting' || one.run === null
          ? routeOf(one.kind)
          : `/run/${one.run}`,
    };
  }
  const count = (kind: NewsKind) => news.filter((n) => n.kind === kind).length;
  const waiting = count('waiting');
  const failed = count('failed');
  const ready = count('ready');
  const parts = [
    waiting > 0 ? `${waiting} waiting` : null,
    failed > 0 ? `${failed} failed` : null,
    ready > 0 ? `${ready} ready to merge` : null,
  ].filter((p) => p !== null);
  return {
    title: `${news.length} updates on ${macName}`,
    body: parts.join(' · '),
    url: routeOf(waiting > 0 ? 'waiting' : failed > 0 ? 'failed' : 'ready'),
  };
}

/** How late a morning brief is still worth a buzz: the check behind it may
 *  come hours after the Mac posted it. */
const BRIEF_FRESH_MS = 4 * 3_600_000;

/** The notification for the Mac's latest morning brief, and which one to
 *  remember (by when it came; null for none). `seen` is the one remembered:
 *  undefined on the first look, which announces nothing. */
export function lookAtBrief(
  seen: number | null | undefined,
  latest: MorningBrief | null,
  now: number
): { note: PhoneNotification | null; seen: number | null } {
  const at = latest?.atMs ?? null;
  const fresh = at !== null && at !== seen && now - at < BRIEF_FRESH_MS;
  return {
    note:
      latest !== null && fresh && seen !== undefined
        ? { title: 'Morning brief', body: latest.headline, url: '/overseer' }
        : null,
    seen: at,
  };
}

/** The tab that lists a kind of news. */
function routeOf(kind: NewsKind): string {
  return kind === 'waiting' ? '/' : '/runs';
}

/** Reads the stored keys; anything unreadable is a first look. */
export function parseSeen(text: string | null): string[] | null {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (Array.isArray(value) && value.every((k) => typeof k === 'string'))
      return value as string[];
  } catch {
    // A corrupt record just reseeds.
  }
  return null;
}
