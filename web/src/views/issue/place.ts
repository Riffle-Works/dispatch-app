// Where a task sits and in what order, as the core reads it: an issue is in
// the project and milestone up its `parent` chain (a milestone's project is
// its parent), and its `milestone` field names its milestone. Lists keep
// `sortOrder`. Pure (no imports), so `node --test` runs place.test.mjs.

export interface PlaceTask {
  id: string;
  fields: Record<string, unknown>;
}

export const CONTAINERS = new Set(['project', 'milestone', 'initiative']);
const DEPTH = 32;

const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

export const kindOf = (t: PlaceTask) => str(t.fields.kind) ?? 'task';
export const isContainer = (t: PlaceTask) => CONTAINERS.has(kindOf(t));

const CLOSED = new Set(['done', 'landed', 'canceled', 'dropped']);
/** How many open tasks each project has, as Tasks lists them: never a container. */
export function openCounts(tasks: readonly (PlaceTask & { project: string })[]): Map<string, number> {
  const n = new Map<string, number>();
  for (const t of tasks)
    if (!isContainer(t) && !CLOSED.has(str(t.fields.status) ?? '')) n.set(t.project, (n.get(t.project) ?? 0) + 1);
  return n;
}

const find = <T extends PlaceTask>(tasks: readonly T[], id: string | null) => (id ? tasks.find((x) => x.id === id) : undefined);

/** The nearest task of `kind` at or above `start`, walking `parent`. */
export function above<T extends PlaceTask>(tasks: readonly T[], start: string | null, kind: string): T | undefined {
  let at = start;
  const seen = new Set<string>();
  for (let i = 0; i < DEPTH && at && !seen.has(at); i++) {
    seen.add(at);
    const t = find(tasks, at);
    if (!t) return undefined;
    if (kindOf(t) === kind) return t;
    at = str(t.fields.parent);
  }
  return undefined;
}

/** The issue a task is a sub-issue of: its parent, when that is not a container. */
export function issueParent<T extends PlaceTask>(tasks: readonly T[], t: PlaceTask): T | undefined {
  const p = find(tasks, str(t.fields.parent));
  return p && !isContainer(p) ? p : undefined;
}

/** A task's milestone: its `milestone` field, else the nearest one up its parents. */
export function milestoneOf<T extends PlaceTask>(tasks: readonly T[], t: PlaceTask): T | undefined {
  const named = find(tasks, str(t.fields.milestone));
  if (named && kindOf(named) === 'milestone') return named;
  return above(tasks, str(t.fields.parent), 'milestone');
}

/** A task's project: its milestone's, else the nearest one up its parents. */
export function projectOf<T extends PlaceTask>(tasks: readonly T[], t: PlaceTask): T | undefined {
  if (kindOf(t) === 'project') return undefined;
  const m = kindOf(t) === 'milestone' ? undefined : milestoneOf(tasks, t);
  return (m && above(tasks, str(m.fields.parent), 'project')) ?? above(tasks, str(t.fields.parent), 'project');
}

/** Whether `parent` holds only a place (none, or a container), so moving the task may rewrite it. */
const parentFree = (tasks: readonly PlaceTask[], t: PlaceTask) => {
  const p = find(tasks, str(t.fields.parent));
  return !p || isContainer(p);
};

/**
 * The fields that put `t` in `project` (a project task id, or null for none).
 * `null` when it cannot move: a sub-issue's project is its parent issue's.
 * A milestone outside the new project is cleared.
 */
export function moveToProject(tasks: readonly PlaceTask[], t: PlaceTask, project: string | null): Record<string, unknown> | null {
  if (!parentFree(tasks, t)) return null;
  const out: Record<string, unknown> = {};
  if (str(t.fields.parent) !== project) out.parent = project;
  const m = milestoneOf(tasks, t);
  if (m && (!project || above(tasks, str(m.fields.parent), 'project')?.id !== project)) {
    if (str(t.fields.milestone)) out.milestone = null;
  }
  return out;
}

/**
 * The fields that put `t` in `milestone` (or none). When the parent only holds
 * a place it follows: the milestone itself, or the old milestone's project.
 */
export function moveToMilestone(tasks: readonly PlaceTask[], t: PlaceTask, milestone: string | null): Record<string, unknown> {
  const out: Record<string, unknown> = { milestone };
  if (!parentFree(tasks, t)) return out;
  if (milestone) {
    if (str(t.fields.parent) !== milestone) out.parent = milestone;
  } else {
    const p = find(tasks, str(t.fields.parent));
    if (p && kindOf(p) === 'milestone') out.parent = str(p.fields.parent);
  }
  return out;
}

const order = (t: PlaceTask) => (typeof t.fields.sortOrder === 'number' ? t.fields.sortOrder : null);

/** By `sortOrder` (unordered last), then when made, then id. */
export function byOrder<T extends PlaceTask>(list: readonly T[]): T[] {
  return [...list].sort((a, b) => {
    const x = order(a);
    const y = order(b);
    if (x !== y) return x === null ? 1 : y === null ? -1 : x - y;
    const c = String(a.fields.created ?? '').localeCompare(String(b.fields.created ?? ''));
    return c || a.id.localeCompare(b.id);
  });
}

/**
 * The `sortOrder` writes that move `id` to index `to` of `list` (already in
 * order). Between two ordered neighbours it takes the midpoint; when a
 * neighbour has none yet, the whole list is numbered 1, 2, 3…
 */
export function reorder(list: readonly PlaceTask[], id: string, to: number): { id: string; sortOrder: number }[] {
  const from = list.findIndex((x) => x.id === id);
  if (from < 0) return [];
  const rest = list.filter((x) => x.id !== id);
  const at = Math.max(0, Math.min(to, rest.length));
  if (at === from) return [];
  const prev = rest[at - 1];
  const next = rest[at];
  const p = prev ? order(prev) : null;
  const n = next ? order(next) : null;
  if ((!prev || p !== null) && (!next || n !== null)) {
    const sortOrder = p === null && n === null ? 1 : p === null ? n! - 1 : n === null ? p + 1 : (p + n) / 2;
    if (sortOrder !== p && sortOrder !== n) return [{ id, sortOrder }];
  }
  const moved = [...rest.slice(0, at), list[from], ...rest.slice(at)];
  return moved.flatMap((x, i) => (order(x) === i + 1 ? [] : [{ id: x.id, sortOrder: i + 1 }]));
}

/** What a container holds: a project's milestones and issues, a milestone's issues, an initiative's projects. */
export function members<T extends PlaceTask>(tasks: readonly T[], c: PlaceTask): { milestones: T[]; issues: T[]; projects: T[] } {
  const k = kindOf(c);
  const live = tasks.filter((x) => x.id !== c.id);
  if (k === 'project') {
    return {
      milestones: byOrder(live.filter((x) => kindOf(x) === 'milestone' && str(x.fields.parent) === c.id)),
      issues: live.filter((x) => !isContainer(x) && !issueParent(tasks, x) && projectOf(tasks, x)?.id === c.id),
      projects: [],
    };
  }
  if (k === 'milestone') {
    return {
      milestones: [],
      issues: live.filter((x) => !isContainer(x) && !issueParent(tasks, x) && milestoneOf(tasks, x)?.id === c.id),
      projects: [],
    };
  }
  if (k === 'initiative') {
    return {
      milestones: [],
      issues: [],
      projects: byOrder(
        live.filter((x) => kindOf(x) === 'project' && (str(x.fields.parent) === c.id || texts(x.fields.initiatives).includes(c.id)))
      ),
    };
  }
  return { milestones: [], issues: [], projects: [] };
}

/** The fields that take a project out of an initiative: its `initiatives` entry, and its parent when that is the initiative. */
export function leaveInitiative(project: PlaceTask, initiative: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const now = texts(project.fields.initiatives);
  if (now.includes(initiative)) out.initiatives = now.filter((x) => x !== initiative);
  if (str(project.fields.parent) === initiative) out.parent = null;
  return out;
}
