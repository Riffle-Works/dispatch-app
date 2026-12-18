// The Graph's data, as the old desktop's dependency chart read it
// (apps/desktop/src/lib/dependencyChart.ts and milestoneMap.ts), built from the
// core's `planning.graph` answer instead of the list's groups: every task in a
// state the chart colours, the waits between them, the lists the inspector
// starts from (the longest open chain, what is ready, in progress, needs you)
// and, for the card levels, the containers as cards with the task waits between
// them counted. The logic is defaults/mods/graph/model.js, typed.
import type { CoreMethods } from '@/core/methods.gen';

export type GraphData = CoreMethods['planning.graph']['result'];
type GraphNode = GraphData['nodes'][number];

export const CONTAINERS = ['initiative', 'project', 'milestone'] as const;
export type CardLevel = (typeof CONTAINERS)[number];
export type Level = CardLevel | 'issue';
/** "No initiative": the projects in none, a card (and a scope) of its own. */
export const NO_INITIATIVE = 'no-initiative';

/** What the card view's cards are, in the words the chart uses, and a card's way down. */
export interface ChartUnit {
  one: string;
  many: string;
  drill?: string;
}

export const UNIT: Record<CardLevel, ChartUnit> = {
  initiative: { one: 'initiative', many: 'initiatives', drill: 'Show its projects' },
  project: { one: 'project', many: 'projects', drill: 'Show its milestones' },
  milestone: { one: 'milestone', many: 'milestones', drill: 'Show its tasks' },
};

/** Where a task stands, as the chart colours it. */
export type ChartState =
  | 'landed'
  | 'ready'
  | 'queued'
  | 'working'
  | 'review'
  | 'landing'
  | 'need-you'
  | 'failed'
  | 'blocked'
  | 'draft';

export interface ChartTask {
  id: string;
  /** Its key (`APP-3`), or null when it has none. Shown where the id never is. */
  key: string | null;
  title: string;
  status: string;
  assignee: string | null;
  estimate: number | null;
  external: boolean;
  state: ChartState;
  /** Its container at each level (null when it has none). */
  home: { milestone: string | null; project: string | null; initiative: string | null };
  /** Its milestone's title, or 'No milestone'. */
  milestoneTitle: string;
}

/** Open asks per task and each task's latest run state. */
export interface ChartContext {
  asks: ReadonlyMap<string, number>;
  lastRun: ReadonlyMap<string, string>;
  /** Each task's key, by id. */
  keys?: ReadonlyMap<string, string>;
  /** Tasks a milestone dispatch holds, to start once their blockers are done. */
  queued?: ReadonlySet<string>;
}

export interface ChartModel {
  byId: ReadonlyMap<string, GraphNode>;
  /** Every node's title in the whole board (so a scoped chart still names its parents). */
  named: ReadonlyMap<string, string>;
  tasks: Map<string, ChartTask>;
  order: string[];
  /** [blocker, blocked] for every wait whose two ends are both tasks here. */
  edges: readonly (readonly [string, string])[];
  blockersOf: ReadonlyMap<string, readonly string[]>;
  dependentsOf: ReadonlyMap<string, readonly string[]>;
  /** Blockers outside this chart (another scope, canceled), per task. */
  hiddenBlockersOf: ReadonlyMap<string, readonly string[]>;
  linked: ReadonlySet<string>;
  unlinkedOpen: readonly string[];
  longestChain: readonly string[];
  readyNow: readonly string[];
  inProgress: readonly string[];
  needsYou: readonly string[];
}

const DRAFTY = new Set(['draft', 'triage', 'backlog']);
const LIVE_RUN = new Set(['starting', 'working', 'reviewing', 'fixing', 'checking']);
const LANDING_RUN = new Set(['pr-open', 'merging', 'landing']);

const isContainer = (n: { kind?: string } | undefined) =>
  n !== undefined && (CONTAINERS as readonly string[]).includes(n.kind ?? '');
const closedState = (n: GraphNode) =>
  n.state === 'completed' || n.state === 'canceled' || n.standing === 'closed';
const canceled = (n: GraphNode) =>
  n.state === 'canceled' || n.status === 'canceled' || n.status === 'dropped';

/** Where a task stands: landed when completed, else what waits on the person, its run, its
 * status and its blockers say. */
export function stateOf(n: GraphNode, ctx: ChartContext): ChartState {
  if (closedState(n)) return 'landed';
  if (ctx.asks.get(n.id)) return 'need-you';
  // A queued task has no live run: the dispatch starts one when its blockers are done.
  if (ctx.queued?.has(n.id)) return 'queued';
  const run = ctx.lastRun.get(n.id);
  if (run === 'failed' || run === 'checks-failed') return 'failed';
  if (run !== undefined && LANDING_RUN.has(run)) return 'landing';
  if (n.status === 'review' || n.state === 'review' || run === 'ready') return 'review';
  if (
    (run !== undefined && LIVE_RUN.has(run)) ||
    n.state === 'started' ||
    n.status === 'working' ||
    n.status === 'in-progress'
  )
    return 'working';
  if (n.standing === 'waiting') return 'blocked';
  if (DRAFTY.has(n.status) || DRAFTY.has(n.state)) return 'draft';
  return 'ready';
}

/** What the Overseer's items and the runs say about each task. */
export function chartContext(
  project: string,
  items: readonly { task?: string | null; project?: string | null }[],
  runs: readonly { task?: string; project?: string; state: string; startedAtMs?: number | null; createdAtMs?: number | null }[],
  tasks: readonly { id: string; key?: string | null }[] = [],
  queued: ReadonlySet<string> = new Set()
): ChartContext {
  const keys = new Map<string, string>();
  for (const t of tasks) if (t.key) keys.set(t.id, t.key);
  const asks = new Map<string, number>();
  for (const it of items) {
    if (it.task && (!it.project || it.project === project)) asks.set(it.task, (asks.get(it.task) ?? 0) + 1);
  }
  const lastRun = new Map<string, string>();
  const at = new Map<string, number>();
  for (const r of runs) {
    if (!r.task || (r.project && r.project !== project)) continue;
    const t = r.startedAtMs ?? r.createdAtMs ?? 0;
    if (!at.has(r.task) || t >= (at.get(r.task) ?? 0)) {
      at.set(r.task, t);
      lastRun.set(r.task, r.state);
    }
  }
  return { asks, lastRun, keys, queued };
}

/**
 * The longest run of open tasks where each waits on the one before, following dependents
 * from blocker to blocked (the old chart's `longestOpenChain`): an iterative depth-first
 * search settles the longest run from each open task, skipping a dependent still on the
 * stack (a cycle), so it is exact for acyclic work and still ends on a cycle. [] when shorter
 * than two.
 */
function longestOpenChain(
  order: readonly string[],
  blockersOf: ReadonlyMap<string, readonly string[]>,
  dependentsOf: ReadonlyMap<string, readonly string[]>,
  isOpen: (id: string) => boolean
): string[] {
  const runFrom = new Map<string, number>();
  const next = new Map<string, string>();
  const onStack = new Set<string>();
  const sources = order.filter((id) => isOpen(id) && !(blockersOf.get(id) ?? []).some(isOpen));
  for (const root of [...sources, ...order]) {
    if (!isOpen(root) || runFrom.has(root)) continue;
    const stack = [{ id: root, child: 0 }];
    onStack.add(root);
    while (stack.length > 0) {
      const frame = stack[stack.length - 1];
      const dependents = dependentsOf.get(frame.id) ?? [];
      if (frame.child < dependents.length) {
        const dependent = dependents[frame.child++];
        if (isOpen(dependent) && !onStack.has(dependent) && !runFrom.has(dependent)) {
          onStack.add(dependent);
          stack.push({ id: dependent, child: 0 });
        }
        continue;
      }
      let best = 1;
      for (const dependent of dependents) {
        const run = runFrom.get(dependent);
        if (run === undefined || run + 1 <= best) continue;
        best = run + 1;
        next.set(frame.id, dependent);
      }
      runFrom.set(frame.id, best);
      onStack.delete(frame.id);
      stack.pop();
    }
  }
  let start: string | undefined;
  let longest = 1;
  for (const id of order) {
    const run = runFrom.get(id) ?? 0;
    if (run > longest) {
      longest = run;
      start = id;
    }
  }
  const chain: string[] = [];
  for (let at = start; at !== undefined; at = next.get(at)) chain.push(at);
  return chain;
}

/** Everything upstream ('up', what it waits on) or downstream ('down', what it unblocks) of
 * `id`, nearest first, breadth first, stopping on cycles. */
export function traceChart(chart: ChartModel, id: string, dir: 'up' | 'down'): Set<string> {
  const step = dir === 'up' ? chart.blockersOf : chart.dependentsOf;
  const reached = new Set<string>();
  const queue = [...(step.get(id) ?? [])];
  for (let head = 0; head < queue.length; head++) {
    const at = queue[head];
    if (reached.has(at)) continue;
    reached.add(at);
    for (const near of step.get(at) ?? []) if (!reached.has(near)) queue.push(near);
  }
  return reached;
}

/** The chart model from a `planning.graph` answer: one task per non-canceled, non-container
 * node, the waits between them, each task's home at every level, and the inspector's lists.
 * `whole` is the unscoped graph, so a scoped chart still knows every container's parents. */
export function chartModel(g: GraphData, ctx: ChartContext, whole: GraphData = g): ChartModel {
  const byId = new Map(whole.nodes.map((n) => [n.id, n]));
  for (const n of g.nodes) byId.set(n.id, n);
  const named = new Map(whole.nodes.map((n) => [n.id, n.title]));
  for (const n of g.nodes) named.set(n.id, n.title);
  const parentOf = new Map<string, string>();
  for (const e of whole.edges) if (e.kind === 'parent') parentOf.set(e.to, e.from);
  for (const e of g.edges) if (e.kind === 'parent') parentOf.set(e.to, e.from);
  const ancestor = (id: string, kind: string): string | null => {
    const seen = new Set([id]);
    for (let at = parentOf.get(id); at !== undefined; at = parentOf.get(at)) {
      if (seen.has(at)) return null;
      seen.add(at);
      if (byId.get(at)?.kind === kind) return at;
    }
    return null;
  };
  const tasks = new Map<string, ChartTask>();
  const order: string[] = [];
  for (const n of g.nodes) {
    if (isContainer(n) || canceled(n)) continue;
    const milestone = n.milestone ?? ancestor(n.id, 'milestone');
    const project =
      n.project ??
      ancestor(n.id, 'project') ??
      (milestone !== null ? (byId.get(milestone)?.project ?? ancestor(milestone, 'project')) : null);
    const initiative = project !== null ? (ancestor(project, 'initiative') ?? NO_INITIATIVE) : null;
    tasks.set(n.id, {
      id: n.id,
      key: ctx.keys?.get(n.id) ?? null,
      title: n.title,
      status: n.status,
      assignee: n.assignee ?? null,
      estimate: n.estimate ?? null,
      external: n.external,
      state: stateOf(n, ctx),
      home: { milestone, project, initiative },
      milestoneTitle: milestone !== null ? (named.get(milestone) ?? milestone) : 'No milestone',
    });
    order.push(n.id);
  }
  const edges: [string, string][] = [];
  const blockersOf = new Map<string, string[]>(order.map((id) => [id, []]));
  const dependentsOf = new Map<string, string[]>(order.map((id) => [id, []]));
  const hiddenBlockersOf = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const e of g.edges) {
    if (e.kind !== 'blocks' || e.from === e.to) continue;
    if (!tasks.has(e.to)) continue;
    if (!tasks.has(e.from)) {
      if (!isContainer(byId.get(e.from))) {
        hiddenBlockersOf.set(e.to, [...(hiddenBlockersOf.get(e.to) ?? []), e.from]);
      }
      continue;
    }
    const key = `${e.from}\u0000${e.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push([e.from, e.to]);
    blockersOf.get(e.to)?.push(e.from);
    dependentsOf.get(e.from)?.push(e.to);
  }
  return finish({ byId, named, tasks, order, edges, blockersOf, dependentsOf, hiddenBlockersOf });
}

/** The derived lists, from the base maps (also after a scope drops tasks). */
function finish(
  base: Pick<
    ChartModel,
    'byId' | 'named' | 'tasks' | 'order' | 'edges' | 'blockersOf' | 'dependentsOf' | 'hiddenBlockersOf'
  >
): ChartModel {
  const { tasks, order, blockersOf, dependentsOf } = base;
  const linked = new Set(
    order.filter((id) => (blockersOf.get(id) ?? []).length > 0 || (dependentsOf.get(id) ?? []).length > 0)
  );
  const isOpen = (id: string) => tasks.get(id)?.state !== 'landed';
  const inStates = (states: readonly ChartState[]) =>
    order.filter((id) => states.includes(tasks.get(id)?.state ?? 'draft'));
  return {
    ...base,
    linked,
    unlinkedOpen: order.filter((id) => !linked.has(id) && isOpen(id)),
    longestChain: longestOpenChain(order, blockersOf, dependentsOf, isOpen),
    readyNow: inStates(['ready']),
    inProgress: inStates(['working', 'review', 'landing']),
    needsYou: inStates(['need-you', 'failed']),
  };
}

/** The chart narrowed to the tasks `keep` accepts (the "No initiative" scope). */
export function narrowChart(chart: ChartModel, keep: (task: ChartTask) => boolean): ChartModel {
  const tasks = new Map([...chart.tasks].filter(([, t]) => keep(t)));
  const order = chart.order.filter((id) => tasks.has(id));
  const edges = chart.edges.filter(([a, b]) => tasks.has(a) && tasks.has(b));
  const blockersOf = new Map(order.map((id) => [id, (chart.blockersOf.get(id) ?? []).filter((x) => tasks.has(x))]));
  const dependentsOf = new Map(order.map((id) => [id, (chart.dependentsOf.get(id) ?? []).filter((x) => tasks.has(x))]));
  return finish({ ...chart, tasks, order, edges, blockersOf, dependentsOf });
}

/** The task ids the Issues level draws: linked tasks, plus the unlinked open ones when asked
 * (or everything when nothing is linked), less landed ones when they are hidden. */
export function drawnTasks(chart: ChartModel, opts: { hideLanded: boolean; showUnlinked: boolean }): string[] {
  const unlinked = new Set(chart.unlinkedOpen);
  const everything = chart.linked.size === 0;
  return chart.order.filter((id) => {
    if (opts.hideLanded && chart.tasks.get(id)?.state === 'landed') return false;
    return everything || chart.linked.has(id) || (opts.showUnlinked && unlinked.has(id));
  });
}

/** A card's health and counts over its tasks. */
export interface ContainerStatus {
  asks: number;
  failed: number;
  working: number;
  review: number;
  done: number;
  total: number;
  health: 'attention' | 'moving' | 'idle' | 'finished';
}

export function containerStatus(children: readonly string[], chart: ChartModel, ctx: ChartContext): ContainerStatus {
  const s = { asks: 0, failed: 0, working: 0, review: 0, done: 0, total: 0 };
  for (const id of children) {
    const t = chart.tasks.get(id);
    if (t === undefined) continue;
    s.total++;
    if (t.state === 'landed') s.done++;
    s.asks += ctx.asks.get(id) ?? 0;
    if (t.state === 'failed') s.failed++;
    else if (t.state === 'working') s.working++;
    else if (t.state === 'review') s.review++;
  }
  const health =
    s.asks + s.failed > 0
      ? 'attention'
      : s.working > 0
        ? 'moving'
        : s.total > 0 && s.done === s.total
          ? 'finished'
          : 'idle';
  return { ...s, health };
}

/** A card's tasks by where they stand, in the order its progress bar draws them. */
export interface Mix {
  landed: number;
  landing: number;
  review: number;
  working: number;
  needYou: number;
  failed: number;
  ready: number;
  /** Drafts, blocked tasks and anything else not yet startable. */
  waiting: number;
}

export const MIX_ORDER: readonly (keyof Mix)[] = [
  'landed',
  'landing',
  'review',
  'working',
  'needYou',
  'failed',
  'ready',
  'waiting',
];
const MIX_OF: Partial<Record<ChartState, keyof Mix>> = {
  'need-you': 'needYou',
  failed: 'failed',
  working: 'working',
  review: 'review',
  landing: 'landing',
  ready: 'ready',
  draft: 'waiting',
  blocked: 'waiting',
};
// Open work most urgent first: what needs you, what broke, then what is moving.
const URGENCY: readonly (keyof Mix)[] = ['needYou', 'failed', 'working', 'review', 'landing', 'ready', 'waiting'];

/** A card's mix, its open tasks most urgent first (model order within a state), and the first
 * ready one as what to start next. */
export function mixOf(
  children: readonly string[],
  chart: ChartModel
): { mix: Mix; open: string[]; next: string | null } {
  const mix: Mix = { landed: 0, landing: 0, review: 0, working: 0, needYou: 0, failed: 0, ready: 0, waiting: 0 };
  const ranked: { id: string; rank: number }[] = [];
  for (const id of children) {
    const t = chart.tasks.get(id);
    if (t === undefined) continue;
    if (t.state === 'landed') {
      mix.landed++;
      continue;
    }
    const key = MIX_OF[t.state] ?? 'waiting';
    mix[key]++;
    ranked.push({ id, rank: URGENCY.indexOf(key) });
  }
  ranked.sort((a, b) => a.rank - b.rank);
  const next = ranked.find((r) => URGENCY[r.rank] === 'ready')?.id ?? null;
  return { mix, open: ranked.map((r) => r.id), next };
}

export interface CardEdge {
  from: string;
  to: string;
  count: number;
}

export interface CardMap {
  ids: string[];
  titleOf: ReadonlyMap<string, string>;
  childrenOf: ReadonlyMap<string, string[]>;
  edges: CardEdge[];
  /** Task pairs [blocker, blocked] behind each card-to-card wait, keyed `${from}\0${to}`. */
  pairs: ReadonlyMap<string, readonly (readonly [string, string])[]>;
  status: ReadonlyMap<string, ContainerStatus>;
  mixes: ReadonlyMap<string, ReturnType<typeof mixOf>>;
}

/** The card level: one card per container of `level` holding tasks (in the core's order,
 * "No initiative" last), the task waits between cards counted with the pairs behind each,
 * and each card's status and mix. */
export function cardMap(chart: ChartModel, level: CardLevel, ctx: ChartContext): CardMap {
  const childrenOf = new Map<string, string[]>();
  for (const id of chart.order) {
    const home = chart.tasks.get(id)?.home[level];
    if (!home) continue;
    const list = childrenOf.get(home);
    if (list === undefined) childrenOf.set(home, [id]);
    else list.push(id);
  }
  const ids = [...chart.byId.values()].filter((n) => n.kind === level && childrenOf.has(n.id)).map((n) => n.id);
  for (const id of childrenOf.keys()) if (id !== NO_INITIATIVE && !ids.includes(id)) ids.push(id);
  if (level === 'initiative' && childrenOf.has(NO_INITIATIVE)) ids.push(NO_INITIATIVE);
  const titleOf = new Map(ids.map((id) => [id, id === NO_INITIATIVE ? 'No initiative' : (chart.named.get(id) ?? id)]));
  const pairs = new Map<string, [string, string][]>();
  for (const [from, to] of chart.edges) {
    const a = chart.tasks.get(from)?.home[level];
    const b = chart.tasks.get(to)?.home[level];
    if (!a || !b || a === b || !titleOf.has(a) || !titleOf.has(b)) continue;
    const key = `${a}\u0000${b}`;
    const list = pairs.get(key);
    if (list === undefined) pairs.set(key, [[from, to]]);
    else list.push([from, to]);
  }
  const edges = [...pairs].map(([key, list]) => {
    const [from, to] = key.split('\u0000');
    return { from, to, count: list.length };
  });
  const status = new Map<string, ContainerStatus>();
  const mixes = new Map<string, ReturnType<typeof mixOf>>();
  for (const id of ids) {
    status.set(id, containerStatus(childrenOf.get(id) ?? [], chart, ctx));
    mixes.set(id, mixOf(childrenOf.get(id) ?? [], chart));
  }
  return { ids, titleOf, childrenOf, edges, pairs, status, mixes };
}

/** The cards less the finished ones (every task landed), and the waits that touch them:
 * what "Hide done" leaves on a card level. */
export function openCards(cards: CardMap): CardMap {
  const ids = cards.ids.filter((id) => cards.status.get(id)?.health !== 'finished');
  if (ids.length === cards.ids.length) return cards;
  const keep = new Set(ids);
  const both = (from: string, to: string) => keep.has(from) && keep.has(to);
  return {
    ...cards,
    ids,
    edges: cards.edges.filter((e) => both(e.from, e.to)),
    pairs: new Map(
      [...cards.pairs].filter(([key]) => {
        const [from, to] = key.split('\u0000');
        return both(from, to);
      })
    ),
  };
}

/** A card's frame for "Box by …": a milestone's project, a project's initiative. */
export function cardParent(chart: ChartModel, level: CardLevel, id: string): { id: string; label: string } | null {
  const up = level === 'milestone' ? 'project' : level === 'project' ? 'initiative' : null;
  if (up === null) return null;
  for (const t of chart.tasks.values()) {
    const p = t.home[level] === id ? t.home[up] : null;
    if (p && p !== NO_INITIATIVE) return { id: p, label: chart.named.get(p) ?? p };
  }
  return null;
}

/** Task fields the whole board's graph is read for (names, kinds, parents,
 *  homes); a change to any other leaves it as it was. */
const SHAPE_FIELDS = new Set([
  'title',
  'kind',
  'parent',
  'project',
  'milestone',
  'initiative',
  'trashed',
  'archived',
]);

/** Whether a core event can change the whole board's graph, so a scoped
 *  chart reads it again rather than keeping the last one. */
export function reshapesWhole(e: { kind: string; params: Record<string, unknown> }): boolean {
  if (e.kind === 'task.appended') return false;
  if (e.kind !== 'task.changed') return true;
  const fields = e.params.fields;
  if (!fields || typeof fields !== 'object') return true;
  return Object.keys(fields).some((f) => SHAPE_FIELDS.has(f));
}
