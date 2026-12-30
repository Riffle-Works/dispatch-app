// The issue list's rules, with only relative imports so `node --test` runs them: what the
// display popover holds, the `task.query` it asks for, how the answer becomes
// sections and nested rows, and what a drag writes (the group's field, and a
// `sortOrder` between the neighbours). The core groups and sorts; this file
// only arranges what it answered and works out edits.

import { sameJson } from '../../lib/same.ts';
import { isLive } from '../issue/run-action.ts';
import { heldForMachine } from '../../lib/machine.ts';
import type { TaskFindings } from '../../lib/security.ts';
import type { Need } from '../../components/needs.ts';

// ---------------------------------------------------------------- display

export type Layout = 'list' | 'board';
export type GroupField = 'progress' | 'status' | 'assignee' | 'priority' | 'labels' | 'project' | 'milestone' | 'parent' | 'none';
export type OrderField = 'manual' | 'priority' | 'status' | 'updated' | 'created' | 'dueDate' | 'estimate' | 'title';
export type SubIssues = 'nested' | 'flat' | 'hidden';
export type Property =
  | 'id'
  | 'status'
  | 'priority'
  | 'assignee'
  | 'labels'
  | 'estimate'
  | 'dueDate'
  | 'milestone'
  | 'project'
  | 'subIssues'
  | 'created'
  | 'updated';

export const GROUP_FIELDS: readonly GroupField[] = ['progress', 'status', 'assignee', 'priority', 'labels', 'project', 'milestone', 'parent', 'none'];
export const ORDER_FIELDS: readonly OrderField[] = ['manual', 'priority', 'status', 'updated', 'created', 'dueDate', 'estimate', 'title'];
export const PROPERTIES: readonly Property[] = [
  'id',
  'status',
  'priority',
  'assignee',
  'labels',
  'estimate',
  'dueDate',
  'milestone',
  'project',
  'subIssues',
  'created',
  'updated',
];

export const GROUP_NAMES: Record<GroupField, string> = {
  progress: 'Running, to do, done',
  status: 'Status',
  assignee: 'Assignee',
  priority: 'Priority',
  labels: 'Label',
  project: 'Project',
  milestone: 'Milestone',
  parent: 'Parent task',
  none: 'No grouping',
};
export const ORDER_NAMES: Record<OrderField, string> = {
  manual: 'Manual',
  priority: 'Priority',
  status: 'Status',
  updated: 'Updated',
  created: 'Created',
  dueDate: 'Due date',
  estimate: 'Estimate',
  title: 'Title',
};
export const PROPERTY_NAMES: Record<Property, string> = {
  id: 'ID',
  status: 'Status',
  priority: 'Priority',
  assignee: 'Assignee',
  labels: 'Labels',
  estimate: 'Estimate',
  dueDate: 'Due date',
  milestone: 'Milestone',
  project: 'Project',
  subIssues: 'Sub-tasks',
  created: 'Created',
  updated: 'Updated',
};

/** What the display popover sets. Saved per viewer, and as a view's `display`. */
export interface Display {
  layout: Layout;
  /** The list's groups; the board's columns. */
  group: GroupField;
  /** Groups within groups; the board's swimlanes. */
  subGroup: GroupField;
  order: OrderField;
  dir: 'asc' | 'desc';
  subIssues: SubIssues;
  emptyGroups: boolean;
  properties: Property[];
}

export const DEFAULT_DISPLAY: Display = {
  layout: 'list',
  group: 'progress',
  subGroup: 'none',
  order: 'priority',
  dir: 'asc',
  subIssues: 'nested',
  emptyGroups: false,
  properties: ['id', 'status', 'priority', 'assignee', 'labels', 'estimate', 'dueDate', 'subIssues'],
};

/** Times read newest first; everything else in its natural order first. */
export const defaultDir = (order: OrderField): 'asc' | 'desc' => (order === 'updated' || order === 'created' ? 'desc' : 'asc');

const oneOf = <T extends string>(list: readonly T[], v: unknown, fallback: T): T =>
  list.includes(v as T) ? (v as T) : fallback;

/** A display from anywhere (localStorage, a saved view), with every bad value
 * replaced by the default, so an old or hand-edited one never breaks the list. */
export function normalizeDisplay(raw: unknown): Display {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_DISPLAY;
  const group = oneOf(GROUP_FIELDS, r.group, d.group);
  let subGroup = oneOf(GROUP_FIELDS, r.subGroup, d.subGroup);
  // Progress is worked out here, not by the core: it groups only at the top.
  if (subGroup === group || subGroup === 'progress' || group === 'progress') subGroup = 'none';
  const order = oneOf(ORDER_FIELDS, r.order, d.order);
  return {
    layout: oneOf(['list', 'board'] as const, r.layout, d.layout),
    group,
    subGroup,
    order,
    dir: oneOf(['asc', 'desc'] as const, r.dir, defaultDir(order)),
    subIssues: oneOf(['nested', 'flat', 'hidden'] as const, r.subIssues, d.subIssues),
    emptyGroups: typeof r.emptyGroups === 'boolean' ? r.emptyGroups : d.emptyGroups,
    properties: Array.isArray(r.properties)
      ? PROPERTIES.filter((p) => (r.properties as unknown[]).includes(p))
      : [...d.properties],
  };
}

/** The board needs columns: with no grouping it falls back to status. */
export const columnsField = (d: Display): GroupField => (d.group === 'none' ? 'status' : d.group);

/** The `task.query` for a display. */
export function queryParams(d: Display, project?: string | null) {
  const group = d.layout === 'board' ? columnsField(d) : d.group;
  const subGroup = d.subGroup !== 'none' && d.subGroup !== group ? d.subGroup : null;
  // Progress groups by runs the core's query does not see: ask ungrouped.
  const asked = group === 'none' || group === 'progress' ? null : group;
  return {
    ...(project ? { project } : { everywhere: true }),
    sort: [{ field: d.order, dir: d.dir }],
    group: asked,
    subGroup: asked === null ? null : subGroup,
    emptyGroups: d.emptyGroups,
    // Milestones, projects and initiatives have their own views.
    filter: { field: 'kind', op: 'is' as const, value: 'task' },
  };
}

// ---------------------------------------------------------------- the answer

export interface IssueLike {
  id: string;
  project: string;
  key?: string | null;
  fields: Record<string, unknown>;
  subIssues?: { total: number; done: number } | null;
}
export interface QueryGroup {
  key?: string | null;
  count: number;
  rows: number[];
  subGroups?: unknown[];
}
export interface QueryResult<T extends IssueLike = IssueLike> {
  tasks: T[];
  total: number;
  groups: QueryGroup[];
}

/** One row: a task, how deep it sits under its parents, how many of its
 * sub-issues are in the same group, and whether they are folded away. */
export interface Row<T extends IssueLike = IssueLike> {
  task: T;
  /** Index into the answer's `tasks`. */
  index: number;
  depth: number;
  children: number;
  collapsed: boolean;
  /** Its live run, when one holds the task (`withRuns`). */
  run?: LiveRun | null;
  /** Its newest run's open security findings, when it has some (`withRuns`). */
  findings?: TaskFindings | null;
  /** What it waits on the person for (`withRuns`). */
  need?: Need | null;
  /** The teammate its agent waits on, when that is not you (`withRuns`). */
  theirs?: string | null;
}
export interface Section<T extends IssueLike = IssueLike> {
  /** The value grouped on; null for "No assignee" and the like, and for the one ungrouped section. */
  key: string | null;
  count: number;
  /** The group's tasks in the core's order (for drag and drop). */
  order: number[];
  /** What to draw: `order` with sub-issues nested and folded. */
  rows: Row<T>[];
  /** Sub-groups (swimlanes), when the display has them. */
  subs: Section<T>[];
}

/** A task's identity across projects. */
export const uid = (t: { project: string; id: string }) => `${t.project}/${t.id}`;

const parentOf = (t: IssueLike) => {
  const p = t.fields.parent;
  return typeof p === 'string' && p ? `${t.project}/${p}` : null;
};

/** Lay out a group's tasks (indexes, in order) as rows. `nested` puts each
 * sub-issue under its parent when the parent is in the same group, keeping
 * the core's order among siblings; `hidden` leaves sub-issues out; `flat`
 * lists them as they come. `collapsed` holds the `uid`s whose sub-issues are
 * folded away. */
export function nest<T extends IssueLike>(
  tasks: readonly T[],
  order: readonly number[],
  mode: SubIssues,
  collapsed: ReadonlySet<string> = new Set()
): Row<T>[] {
  if (mode === 'hidden') {
    return order.filter((i) => !parentOf(tasks[i])).map((i) => ({ task: tasks[i], index: i, depth: 0, children: 0, collapsed: false }));
  }
  if (mode === 'flat') {
    return order.map((i) => ({ task: tasks[i], index: i, depth: 0, children: 0, collapsed: false }));
  }
  const here = new Map<string, number>();
  for (const i of order) here.set(uid(tasks[i]), i);
  const kids = new Map<string, number[]>();
  const roots: number[] = [];
  for (const i of order) {
    const p = parentOf(tasks[i]);
    if (p && p !== uid(tasks[i]) && here.has(p)) {
      if (!kids.has(p)) kids.set(p, []);
      kids.get(p)!.push(i);
    } else roots.push(i);
  }
  const out: Row<T>[] = [];
  const seen = new Set<number>();
  const walk = (i: number, depth: number, shown: boolean) => {
    if (seen.has(i)) return;
    seen.add(i);
    const id = uid(tasks[i]);
    const mine = kids.get(id) ?? [];
    const folded = collapsed.has(id);
    if (shown) out.push({ task: tasks[i], index: i, depth, children: mine.length, collapsed: folded && mine.length > 0 });
    for (const k of mine) walk(k, depth + 1, shown && !folded);
  };
  for (const r of roots) walk(r, 0, true);
  // A loop of parents (a → b → a) has no root: list what is left flat.
  for (const i of order) if (!seen.has(i)) walk(i, 0, true);
  return out;
}

/** Tasks store "nobody" as the assignee `none`: that group is "No assignee". */
const EMPTY_KEYS = new Set(['none', '']);
const asGroup = (g: unknown): QueryGroup => {
  const o = (g ?? {}) as Partial<QueryGroup>;
  return { key: o.key ?? null, count: o.count ?? 0, rows: Array.isArray(o.rows) ? o.rows : [], subGroups: o.subGroups ?? [] };
};

/** The core's answer as sections to draw. With no grouping, one section holds
 * every task in order. */
export function sections<T extends IssueLike>(
  result: QueryResult<T>,
  d: Pick<Display, 'subIssues'> & Partial<Pick<Display, 'group' | 'subGroup'>>,
  collapsed: ReadonlySet<string> = new Set()
): Section<T>[] {
  const key = (k: string | null | undefined, field?: GroupField) =>
    field === 'assignee' && k != null && EMPTY_KEYS.has(k) ? null : (k ?? null);
  const make = (g: QueryGroup, field?: GroupField, sub?: GroupField): Section<T> => ({
    key: key(g.key, field),
    count: g.count,
    order: g.rows,
    rows: nest(result.tasks, g.rows, d.subIssues, collapsed),
    subs: (g.subGroups ?? []).map((s) => make(asGroup(s), sub)),
  });
  if (!result.groups.length) {
    const all = result.tasks.map((_, i) => i);
    return [make({ key: null, count: result.total ?? all.length, rows: all })];
  }
  const list = result.groups.map((g) => make(asGroup(g), d.group, d.subGroup));
  // "No assignee" goes last, as the core orders groups with no value.
  return [...list.filter((s) => s.key !== null), ...list.filter((s) => s.key === null)];
}

/** Every distinct key across sub-groups, in first-seen order: the board's swimlanes. */
export function laneKeys(list: readonly Section[]): (string | null)[] {
  const keys: (string | null)[] = [];
  for (const s of list) for (const sub of s.subs) if (!keys.includes(sub.key)) keys.push(sub.key);
  // No value last, as the core orders groups.
  return [...keys.filter((k) => k !== null), ...keys.filter((k) => k === null)];
}

// ---------------------------------------------------------------- drag and drop

/** A `task.set` change, without the task's id and project. */
export interface Change {
  status?: string;
  priority?: string;
  assignee?: string | null;
  fields?: Record<string, unknown>;
}

const merge = (a: Change | null, b: Change | null): Change | null => {
  if (!a) return b;
  if (!b) return a;
  return { ...a, ...b, fields: a.fields || b.fields ? { ...a.fields, ...b.fields } : undefined };
};

/** What moving a task from one group to another writes; null when nothing
 * should change (the same group, or a field a drag can't set: the project). */
export function moveChange(field: GroupField, from: string | null, to: string | null, task: IssueLike): Change | null {
  if (from === to || field === 'none') return null;
  switch (field) {
    case 'status':
      return to ? { status: to } : null;
    case 'priority':
      return { priority: to ?? 'none' };
    case 'assignee':
      return { assignee: to };
    case 'milestone':
    case 'parent':
      // The task can't be its own parent.
      if (field === 'parent' && to === task.id) return null;
      return { fields: { [field]: to } };
    case 'labels': {
      const now = Array.isArray(task.fields.labels) ? (task.fields.labels as string[]) : [];
      const next = now.filter((l) => l !== from);
      if (to && !next.includes(to)) next.push(to);
      return { fields: { labels: next } };
    }
    default:
      return null;
  }
}

/** Gap between manual positions when the list is numbered afresh. */
export const STEP = 1024;

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Where to put `id` so it lands at `to` among `list` (the group's tasks in
 * manual order; `to` counts in the list without `id`, so `list.length - 1`…
 * or past the end puts it last). One task's `sortOrder` between its new
 * neighbours when there is room, else the whole list numbered afresh. */
export function reorder(
  list: readonly { id: string; sortOrder?: unknown }[],
  id: string,
  to: number
): { id: string; sortOrder: number }[] {
  const others = list.filter((t) => t.id !== id);
  const at = Math.max(0, Math.min(to, others.length));
  const prev = at > 0 ? num(others[at - 1].sortOrder) : null;
  const next = at < others.length ? num(others[at].sortOrder) : null;
  const hasPrev = at > 0;
  const hasNext = at < others.length;
  let value: number | null = null;
  if (!hasPrev && !hasNext) value = 0;
  else if (!hasPrev && next !== null) value = next - STEP;
  else if (!hasNext && prev !== null) value = prev + STEP;
  else if (prev !== null && next !== null && next - prev > 1e-6) value = prev + (next - prev) / 2;
  if (value !== null) return [{ id, sortOrder: value }];
  // No room, or a neighbour has no place yet: number them all, in the new order.
  const final = [...others.slice(0, at), { id, sortOrder: null }, ...others.slice(at)];
  return final
    .map((t, i) => ({ id: t.id, sortOrder: (i + 1) * STEP, was: num(t.sortOrder) }))
    .filter((t) => t.id === id || t.was !== t.sortOrder)
    .map(({ id: x, sortOrder }) => ({ id: x, sortOrder }));
}

/** A drop: the task, where it came from and where it goes (group and lane
 * keys, and the index among the target group's tasks to land at). */
export interface Drop {
  index: number;
  from: { group: string | null; lane?: string | null };
  to: { group: string | null; lane?: string | null; at: number };
}

/** Every `task.set` a drop makes: the moved task's group fields (and lane
 * fields) plus, in manual order, the `sortOrder`s that place it. */
export function dropChanges<T extends IssueLike>(
  result: QueryResult<T>,
  target: Section<T>,
  drop: Drop,
  fields: { group: GroupField; lane: GroupField },
  manual: boolean
): { task: T; change: Change }[] {
  const task = result.tasks[drop.index];
  let mine = merge(
    moveChange(fields.group, drop.from.group, drop.to.group, task),
    fields.lane !== 'none' && drop.to.lane !== undefined
      ? moveChange(fields.lane, drop.from.lane ?? null, drop.to.lane, task)
      : null
  );
  const out: { task: T; change: Change }[] = [];
  if (manual) {
    const list = target.order.map((i) => ({ id: uid(result.tasks[i]), sortOrder: result.tasks[i].fields.sortOrder, i }));
    // `at` counts rows with the task still in place when it is the same group.
    const before = list.slice(0, drop.to.at).filter((t) => t.id === uid(task)).length;
    const places = reorder(list, uid(task), drop.to.at - before);
    for (const p of places) {
      const item = list.find((t) => t.id === p.id);
      const t = item ? result.tasks[item.i] : task;
      const change: Change = { fields: { sortOrder: p.sortOrder } };
      if (uid(t) === uid(task)) mine = merge(mine, change);
      else out.push({ task: t, change });
    }
  }
  if (mine) out.unshift({ task, change: mine });
  return out;
}

/** Move a task between groups in the answer, before the core says so, so a
 * drop lands at once. Groups are matched by key, lanes by their key inside
 * the group. Counts follow. */
export function moveInResult<T extends IssueLike>(result: QueryResult<T>, drop: Drop): QueryResult<T> {
  // A section's null key is the core's `none` for the assignee.
  const same = (k: string | null | undefined, want: string | null | undefined) =>
    (k ?? null) === (want ?? null) || (want === null && k != null && EMPTY_KEYS.has(k));
  const strip = (g: QueryGroup, lane: string | null | undefined): QueryGroup => {
    const rows = g.rows.filter((r) => r !== drop.index);
    const subs = (g.subGroups ?? []).map(asGroup).map((s) => (lane === undefined || same(s.key, lane) ? strip(s, undefined) : s));
    return { ...g, rows, count: g.count - (rows.length < g.rows.length ? 1 : 0), subGroups: subs };
  };
  // `to.at` counts the task in place when it moves within its own group or lane.
  const add = (g: QueryGroup, lane: string | null | undefined, original: QueryGroup): QueryGroup => {
    let subs = (g.subGroups ?? []).map(asGroup);
    if (lane !== undefined) {
      if (!subs.some((s) => same(s.key, lane))) subs = [...subs, { key: lane, count: 0, rows: [], subGroups: [] }];
      const before = (original.subGroups ?? []).map(asGroup).find((s) => same(s.key, lane));
      subs = subs.map((s) => (same(s.key, lane) ? add(s, undefined, before ?? s) : s));
    }
    const rows = g.rows.filter((r) => r !== drop.index);
    const was = original.rows.indexOf(drop.index);
    const at = Math.max(0, Math.min(drop.to.at - (was >= 0 && was < drop.to.at ? 1 : 0), rows.length));
    rows.splice(at, 0, drop.index);
    return { ...g, rows, count: g.count + (g.rows.includes(drop.index) ? 0 : 1), subGroups: subs };
  };
  const groups = result.groups.length ? result.groups : [{ key: null, count: result.total, rows: result.tasks.map((_, i) => i) }];
  const next = groups.map((g) => {
    let out = g;
    if (same(g.key, drop.from.group)) out = strip(out, drop.from.lane);
    if (same(g.key, drop.to.group)) out = add(out, drop.to.lane, g);
    return out;
  });
  // Ungrouped, the one section becomes an explicit group so its order holds.
  return { ...result, groups: next };
}

/** Statuses that count a sub-issue as done, when the core gives no `statusType`. */
const DONE = new Set(['done', 'landed', 'completed']);

/** Sub-issue progress per parent `uid`, counted from the answer's own tasks:
 * for parents the core sends no `subIssues` for (it does once A5 lands). */
export function childProgress(tasks: readonly IssueLike[]): Map<string, { total: number; done: number }> {
  const out = new Map<string, { total: number; done: number }>();
  for (const t of tasks) {
    const p = parentOf(t);
    if (!p) continue;
    const c = out.get(p) ?? { total: 0, done: 0 };
    c.total += 1;
    const type = t.fields.statusType;
    if (type === 'completed' || (type === undefined && DONE.has(String(t.fields.status)))) c.done += 1;
    out.set(p, c);
  }
  return out;
}

/** Whether two `childProgress` maps count the same, so a new answer that
 *  moves no sub-issue keeps the old map and the rows reading it stay put. */
export function sameProgress(
  a: ReadonlyMap<string, { total: number; done: number }>,
  b: ReadonlyMap<string, { total: number; done: number }>
): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    const w = b.get(k);
    if (!w || w.total !== v.total || w.done !== v.done) return false;
  }
  return true;
}

/** Whether two lists hold the same items in the same order. */
export function sameList<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** Whether a row (or card) would draw the same: its task, its place in the
 *  answer, and the order of the section it drops into. Each answer rebuilds
 *  every row, so the memo'd rows compare by contents; a row kept from an
 *  older answer is still right, as it reads only indexes, never stale tasks. */
export function sameRowProps<T extends IssueLike>(
  a: { row: Row<T>; place: { section: Section<T>; group: string | null; lane?: string | null } },
  b: { row: Row<T>; place: { section: Section<T>; group: string | null; lane?: string | null } }
): boolean {
  const [r, s] = [a.row, b.row];
  return (
    r.index === s.index &&
    r.depth === s.depth &&
    r.children === s.children &&
    r.collapsed === s.collapsed &&
    (r.run?.id ?? null) === (s.run?.id ?? null) &&
    (r.run?.since ?? null) === (s.run?.since ?? null) &&
    !r.run?.held === !s.run?.held &&
    (r.findings?.run ?? null) === (s.findings?.run ?? null) &&
    (r.findings?.count ?? 0) === (s.findings?.count ?? 0) &&
    (r.findings?.high ?? 0) === (s.findings?.high ?? 0) &&
    sameJson(r.need ?? null, s.need ?? null) &&
    (r.theirs ?? null) === (s.theirs ?? null) &&
    a.place.group === b.place.group &&
    (a.place.lane ?? null) === (b.place.lane ?? null) &&
    sameList(a.place.section.order, b.place.section.order) &&
    sameJson(r.task, s.task)
  );
}

// ---------------------------------------------------------------- progress

/** A task's live run: which, and since when it has been working. */
export interface LiveRun {
  id: string;
  since: number;
  /** Held until the Mac has room: its agent has not started. */
  held?: boolean;
}

/** Statuses that mean finished: the Done group. */
export const DONE_STATUSES: ReadonlySet<string> = new Set(['done', 'landed', 'canceled', 'cancelled', 'dropped', 'duplicate']);

/** Each task's newest live run, by `project/task` as the run names it: the
 *  task's id or its key. Read it with `forTask`. */
export function liveRuns(
  runs: readonly {
    id: string;
    project: string;
    task: string;
    state: string;
    waitingOn?: readonly unknown[] | null;
    pending?: { do: string } | null;
    createdAtMs?: number;
    updatedAtMs: number;
  }[]
): Map<string, LiveRun & { at: number }> {
  const out = new Map<string, LiveRun & { at: number }>();
  for (const r of runs) {
    if (!isLive(r)) continue;
    const k = `${r.project}/${r.task}`;
    const had = out.get(k);
    if (!had || r.updatedAtMs > had.at) out.set(k, { id: r.id, since: r.createdAtMs ?? r.updatedAtMs, held: heldForMachine(r), at: r.updatedAtMs });
  }
  return out;
}

/** A task's entry in a map keyed by how runs name tasks: its `uid`, else its key. */
export function forTask<V>(map: ReadonlyMap<string, V>, t: IssueLike): V | undefined {
  return map.get(uid(t)) ?? (t.key ? map.get(`${t.project}/${t.key}`) : undefined);
}

/** Whether two live-run maps say the same (ids, start times, and whether held). */
export function sameLive(a: ReadonlyMap<string, LiveRun>, b: ReadonlyMap<string, LiveRun>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    const w = b.get(k);
    if (!w || w.id !== v.id || w.since !== v.since || !w.held !== !v.held) return false;
  }
  return true;
}

export const PROGRESS_KEYS = ['needs', 'running', 'todo', 'done'] as const;

/** The answer as Needs you (it waits on the person, whatever its run or
 *  status), Running (a live run holds it, whatever its status), To do (the
 *  rest) and Done (a finished status), each in the core's order. Empty groups
 *  are left out unless `emptyGroups`. Needs you is flat, sub-tasks included:
 *  a folded parent, or a display without sub-tasks, never hides what waits. */
export function progressSections<T extends IssueLike>(
  result: QueryResult<T>,
  live: ReadonlyMap<string, LiveRun>,
  d: Pick<Display, 'subIssues'> & Partial<Pick<Display, 'emptyGroups'>>,
  collapsed: ReadonlySet<string> = new Set(),
  needs: ReadonlyMap<string, Need> = new Map()
): Section<T>[] {
  const order: Record<(typeof PROGRESS_KEYS)[number], number[]> = { needs: [], running: [], todo: [], done: [] };
  const all = result.groups.length ? result.groups.flatMap((g) => asGroup(g).rows) : result.tasks.map((_, i) => i);
  for (const i of all) {
    const t = result.tasks[i];
    if (!t) continue;
    if (forTask(needs, t)) order.needs.push(i);
    else if (forTask(live, t)) order.running.push(i);
    else if (DONE_STATUSES.has(String(t.fields.status ?? ''))) order.done.push(i);
    else order.todo.push(i);
  }
  return PROGRESS_KEYS.filter((k) => d.emptyGroups || order[k].length > 0).map((key) => ({
    key,
    count: order[key].length,
    order: order[key],
    rows: nest(result.tasks, order[key], key === 'needs' ? 'flat' : d.subIssues, collapsed),
    subs: [],
  }));
}

/** Every row with its task's live run, open security findings, what it waits
 *  on you for and the teammate it waits on (or null), sub-groups too. */
export function withRuns<T extends IssueLike>(
  list: Section<T>[],
  live: ReadonlyMap<string, LiveRun>,
  findings: ReadonlyMap<string, TaskFindings> = new Map(),
  needs: ReadonlyMap<string, Need> = new Map(),
  theirs: ReadonlyMap<string, string> = new Map()
): Section<T>[] {
  return list.map((s) => ({
    ...s,
    rows: s.rows.map((r) => ({
      ...r,
      run: forTask(live, r.task) ?? null,
      findings: forTask(findings, r.task) ?? null,
      need: forTask(needs, r.task) ?? null,
      theirs: theirs.get(r.task.id) ?? null,
    })),
    subs: withRuns(s.subs, live, findings, needs, theirs),
  }));
}
