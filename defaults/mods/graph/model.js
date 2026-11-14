// The Graph's data, as the old desktop's dependency chart read it, built from
// the core's `planning.graph` answer: every task in a state the chart colours,
// the waits between them, the lists the side panel starts from (the longest
// open chain, what is ready, in progress, needs you) and, for the card levels,
// the containers as cards with the task waits between them counted.

export const CONTAINERS = ["initiative", "project", "milestone"];
// "No initiative": the projects in none, a card (and a scope) of its own.
export const NO_INITIATIVE = "no-initiative";

// Each level's words and its way down.
export const UNIT = {
  initiative: { one: "initiative", many: "initiatives", drill: "Show its projects" },
  project: { one: "project", many: "projects", drill: "Show its milestones" },
  milestone: { one: "milestone", many: "milestones", drill: "Show its tasks" },
};

// How each task state reads: its word and its tone (theme tone names; null
// keeps no hue). Ready keeps no hue, blocked and draft are quiet, landed is
// dashed and quiet.
export const STATE = {
  "need-you": { label: "Needs you", tone: "signal" },
  failed: { label: "Failed", tone: "failure" },
  working: { label: "Working", tone: "working" },
  review: { label: "In review", tone: "done" },
  landing: { label: "Landing", tone: "working" },
  ready: { label: "Ready", tone: null },
  blocked: { label: "Blocked", tone: null },
  draft: { label: "Draft", tone: null },
  landed: { label: "Landed", tone: null },
};
export const STATE_ORDER = ["need-you", "failed", "working", "review", "landing", "ready", "blocked", "draft", "landed"];

// A container's health: attention means asks or failures.
export const HEALTH = {
  attention: { label: "Attention", tone: "signal" },
  moving: { label: "Moving", tone: "working" },
  idle: { label: "Idle", tone: "idle" },
  finished: { label: "Finished", tone: "done" },
};

// A card's four urgent counts, in the top bar's glyphs.
export const CELLS = [
  { key: "asks", glyph: "●", tone: "signal", label: "asks" },
  { key: "failed", glyph: "✕", tone: "failure", label: "failed" },
  { key: "working", glyph: "◐", tone: "working", label: "working" },
  { key: "review", glyph: "◇", tone: "done", label: "in review" },
];

// The bar's segments, landed first; each sized by its task count.
export const MIX_ORDER = ["landed", "landing", "review", "working", "needYou", "failed", "ready", "waiting"];
const MIX_OF = { "need-you": "needYou", failed: "failed", working: "working", review: "review", landing: "landing", ready: "ready", draft: "waiting", blocked: "waiting" };
const URGENCY = ["needYou", "failed", "working", "review", "landing", "ready", "waiting"];

// The highlight chips: the reference map's three, plus what needs you.
export const PRESETS = [
  { id: "chain", label: "Longest chain", blurb: "The longest run of open tasks where each waits on the one before. Nothing at its end can land until every step before it does.", ids: (c) => c.longestChain },
  { id: "ready", label: "Ready", blurb: "Open tasks whose blockers have all landed, or that have none.", ids: (c) => c.readyNow },
  { id: "moving", label: "In progress", blurb: "Tasks working, in review or landing.", ids: (c) => c.inProgress },
  { id: "needs-you", label: "Needs you", blurb: "Tasks with an ask waiting on you, or whose last run failed.", ids: (c) => c.needsYou },
];

const DRAFTY = new Set(["draft", "triage", "backlog"]);
const LIVE_RUN = new Set(["starting", "working", "reviewing", "fixing", "checking"]);
const LANDING_RUN = new Set(["pr-open", "merging", "landing"]);

const isContainer = (n) => CONTAINERS.includes(n.kind);
const closedState = (n) => n.state === "completed" || n.state === "canceled" || n.standing === "closed";
const canceled = (n) => n.state === "canceled" || ["canceled", "dropped"].includes(n.status);

// Where a task stands, as the chart colours it: landed when completed, else
// what waits on the person, its run, its status and its blockers say.
export function stateOf(n, ctx) {
  if (closedState(n)) return "landed";
  if (ctx.asks.get(n.id)) return "need-you";
  const run = ctx.lastRun.get(n.id);
  if (run === "failed" || run === "checks-failed") return "failed";
  if (run && LANDING_RUN.has(run)) return "landing";
  if (n.status === "review" || n.state === "review" || (run && ["ready"].includes(run))) return "review";
  if ((run && LIVE_RUN.has(run)) || n.state === "started" || ["working", "in-progress"].includes(n.status)) return "working";
  if (n.standing === "waiting") return "blocked";
  if (DRAFTY.has(n.status) || DRAFTY.has(n.state)) return "draft";
  return "ready";
}

// What the person's Overseer items and the runs say about each task: open
// asks per task and each task's latest run state.
export function context(project, items, runList) {
  const asks = new Map();
  for (const it of items) if (it.task && (!it.project || it.project === project)) asks.set(it.task, (asks.get(it.task) ?? 0) + 1);
  const lastRun = new Map();
  const at = new Map();
  for (const r of runList) {
    if (!r.task) continue;
    const t = r.startedAtMs ?? r.createdAtMs ?? 0;
    if (!at.has(r.task) || t >= at.get(r.task)) {
      at.set(r.task, t);
      lastRun.set(r.task, r.state);
    }
  }
  return { asks, lastRun };
}

// The longest run of open tasks where each waits on the one before, as the
// old chart found it: a depth-first search settling the longest run from each
// open task, skipping a dependent still on the stack (a cycle). [] when
// shorter than two.
function longestOpenChain(order, blockersOf, dependentsOf, isOpen) {
  const runFrom = new Map();
  const next = new Map();
  const onStack = new Set();
  const sources = order.filter((id) => isOpen(id) && !(blockersOf.get(id) ?? []).some(isOpen));
  for (const root of [...sources, ...order]) {
    if (!isOpen(root) || runFrom.has(root)) continue;
    const stack = [{ id: root, child: 0 }];
    onStack.add(root);
    while (stack.length) {
      const f = stack[stack.length - 1];
      const deps = dependentsOf.get(f.id) ?? [];
      if (f.child < deps.length) {
        const d = deps[f.child++];
        if (isOpen(d) && !onStack.has(d) && !runFrom.has(d)) {
          onStack.add(d);
          stack.push({ id: d, child: 0 });
        }
        continue;
      }
      let best = 1;
      for (const d of deps) {
        const run = runFrom.get(d);
        if (run === undefined || run + 1 <= best) continue;
        best = run + 1;
        next.set(f.id, d);
      }
      runFrom.set(f.id, best);
      onStack.delete(f.id);
      stack.pop();
    }
  }
  let start;
  let longest = 1;
  for (const id of order) {
    const run = runFrom.get(id) ?? 0;
    if (run > longest) {
      longest = run;
      start = id;
    }
  }
  const chain = [];
  for (let at = start; at !== undefined; at = next.get(at)) chain.push(at);
  return chain;
}

// Everything upstream ("up", what it waits on) or downstream ("down", what it
// unblocks) of a task, breadth first, stopping on cycles.
export function trace(chart, id, dir) {
  const step = dir === "up" ? chart.blockersOf : chart.dependentsOf;
  const reached = new Set();
  const queue = [...(step.get(id) ?? [])];
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i];
    if (reached.has(at)) continue;
    reached.add(at);
    for (const near of step.get(at) ?? []) if (!reached.has(near)) queue.push(near);
  }
  return reached;
}

// The chart model from a `planning.graph` answer: one task per non-canceled,
// non-container node, the blocking waits between them, each task's home at
// every level, and the side panel's lists.
export function chartModel(g, ctx, whole = g) {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const named = new Map(whole.nodes.map((n) => [n.id, n.title]));
  const parentOf = new Map();
  for (const e of g.edges) if (e.kind === "parent") parentOf.set(e.to, e.from);
  const ancestor = (id, kind) => {
    const seen = new Set([id]);
    for (let at = parentOf.get(id); at; at = parentOf.get(at)) {
      if (seen.has(at)) return null;
      seen.add(at);
      if (byId.get(at)?.kind === kind) return at;
    }
    return null;
  };
  const tasks = new Map();
  const order = [];
  for (const n of g.nodes) {
    if (isContainer(n) || canceled(n)) continue;
    const milestone = n.milestone ?? ancestor(n.id, "milestone");
    const project = n.project ?? ancestor(n.id, "project") ?? (milestone ? (byId.get(milestone)?.project ?? ancestor(milestone, "project")) : null);
    const initiative = project ? (ancestor(project, "initiative") ?? NO_INITIATIVE) : null;
    tasks.set(n.id, {
      id: n.id,
      title: n.title,
      status: n.status,
      assignee: n.assignee ?? null,
      estimate: n.estimate ?? null,
      external: !!n.external,
      state: stateOf(n, ctx),
      home: { milestone, project, initiative },
      milestoneTitle: milestone ? (named.get(milestone) ?? milestone) : "No milestone",
    });
    order.push(n.id);
  }
  const edges = [];
  const blockersOf = new Map(order.map((id) => [id, []]));
  const dependentsOf = new Map(order.map((id) => [id, []]));
  const hiddenBlockersOf = new Map();
  const seen = new Set();
  for (const e of g.edges) {
    if (e.kind !== "blocks" || e.from === e.to) continue;
    if (!tasks.has(e.to)) continue;
    if (!tasks.has(e.from)) {
      if (!isContainer(byId.get(e.from) ?? {})) hiddenBlockersOf.set(e.to, [...(hiddenBlockersOf.get(e.to) ?? []), e.from]);
      continue;
    }
    const key = `${e.from}\u0000${e.to}`;
    if (seen.has(key)) continue;
    seen.add(key);
    edges.push([e.from, e.to]);
    blockersOf.get(e.to).push(e.from);
    dependentsOf.get(e.from).push(e.to);
  }
  const linked = new Set(order.filter((id) => blockersOf.get(id).length || dependentsOf.get(id).length));
  const isOpen = (id) => tasks.get(id)?.state !== "landed";
  const inStates = (states) => order.filter((id) => states.includes(tasks.get(id).state));
  return {
    byId,
    named,
    tasks,
    order,
    edges,
    blockersOf,
    dependentsOf,
    hiddenBlockersOf,
    linked,
    unlinkedOpen: order.filter((id) => !linked.has(id) && isOpen(id)),
    longestChain: longestOpenChain(order, blockersOf, dependentsOf, isOpen),
    readyNow: inStates(["ready"]),
    inProgress: inStates(["working", "review", "landing"]),
    needsYou: inStates(["need-you", "failed"]),
  };
}

// The task ids the Issues level draws: linked tasks, plus the unlinked open
// ones when asked (or everything when nothing is linked), less landed ones
// when they are hidden.
export function drawnTasks(chart, opts) {
  const unlinked = new Set(chart.unlinkedOpen);
  const everything = chart.linked.size === 0;
  return chart.order.filter((id) => {
    if (opts.hideLanded && chart.tasks.get(id).state === "landed") return false;
    return everything || chart.linked.has(id) || (opts.showUnlinked && unlinked.has(id));
  });
}

// A card's progress and health over its tasks: asks, failures, working and
// review counts, done of total.
export function containerStatus(children, chart, ctx) {
  const s = { asks: 0, failed: 0, working: 0, review: 0, done: 0, total: 0 };
  for (const id of children) {
    const t = chart.tasks.get(id);
    s.total++;
    if (t.state === "landed") s.done++;
    s.asks += ctx.asks.get(id) ?? 0;
    if (t.state === "failed") s.failed++;
    else if (t.state === "working") s.working++;
    else if (t.state === "review") s.review++;
  }
  const health = s.asks + s.failed > 0 ? "attention" : s.working > 0 ? "moving" : s.total > 0 && s.done === s.total ? "finished" : "idle";
  return { ...s, health };
}

// A card's tasks by where they stand (the bar), its open tasks most urgent
// first, and the first ready one as what to start next.
export function mixOf(children, chart) {
  const mix = Object.fromEntries(MIX_ORDER.map((k) => [k, 0]));
  const ranked = [];
  for (const id of children) {
    const t = chart.tasks.get(id);
    if (t.state === "landed") {
      mix.landed++;
      continue;
    }
    const key = MIX_OF[t.state] ?? "waiting";
    mix[key]++;
    ranked.push({ id, rank: URGENCY.indexOf(key) });
  }
  ranked.sort((a, b) => a.rank - b.rank);
  const next = ranked.find((r) => URGENCY[r.rank] === "ready")?.id ?? null;
  return { mix, open: ranked.map((r) => r.id), next };
}

// The card level: one card per container of `level` holding tasks (in the
// core's order, "No initiative" last), the task waits between cards counted
// with the pairs behind each, and each card's status and mix.
export function cardMap(chart, level, ctx) {
  const childrenOf = new Map();
  for (const id of chart.order) {
    const home = chart.tasks.get(id).home[level];
    if (!home) continue;
    if (!childrenOf.has(home)) childrenOf.set(home, []);
    childrenOf.get(home).push(id);
  }
  const ids = [...chart.byId.values()].filter((n) => n.kind === level && childrenOf.has(n.id)).map((n) => n.id);
  for (const id of childrenOf.keys()) if (id !== NO_INITIATIVE && !ids.includes(id)) ids.push(id);
  if (level === "initiative" && childrenOf.has(NO_INITIATIVE)) ids.push(NO_INITIATIVE);
  const titleOf = new Map(ids.map((id) => [id, id === NO_INITIATIVE ? "No initiative" : (chart.named.get(id) ?? id)]));
  const pairs = new Map();
  for (const [from, to] of chart.edges) {
    const a = chart.tasks.get(from).home[level];
    const b = chart.tasks.get(to).home[level];
    if (!a || !b || a === b || !titleOf.has(a) || !titleOf.has(b)) continue;
    const key = `${a}\u0000${b}`;
    if (!pairs.has(key)) pairs.set(key, []);
    pairs.get(key).push([from, to]);
  }
  const edges = [...pairs].map(([key, list]) => {
    const [from, to] = key.split("\u0000");
    return { from, to, count: list.length };
  });
  const status = new Map();
  const mixes = new Map();
  for (const id of ids) {
    status.set(id, containerStatus(childrenOf.get(id), chart, ctx));
    mixes.set(id, mixOf(childrenOf.get(id), chart));
  }
  return { ids, titleOf, childrenOf, edges, pairs, status, mixes };
}

// A card's parent for "Box by …": a milestone's project, a project's initiative.
export function cardParent(chart, level, id) {
  const up = level === "milestone" ? "project" : level === "project" ? "initiative" : null;
  if (!up) return null;
  for (const t of chart.tasks.values()) {
    const p = t.home[level] === id ? t.home[up] : null;
    if (p && p !== NO_INITIATIVE) return { id: p, label: chart.named.get(p) ?? p };
  }
  return null;
}
