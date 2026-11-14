// The Graph, as the old desktop's (0.56) dependency chart: Projects,
// Milestones and Issues levels (Initiatives when there are any), a card per
// container with its progress bar, health and the task waits to other cards
// counted on the lines between them, or every linked task at the Issues
// level. Drag to pan, scroll or pinch to zoom, + − and fit at the corner. A
// click traces what a node waits on (amber) and what it unblocks (teal); a
// double-click, or the side panel's first button, goes a level down. Find,
// the highlight chips, Display and the side panel sit in the toolbar.
// `panel.show {mod: "graph", args: {project, scope: {kind, id}, level}}`
// opens it on any scope.

import { View, div, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { projects, core, args, recent, theme, px, run, call, overseer, runs, Mark, markBounds } from "dispatch";
import { CONTAINERS, NO_INITIATIVE, UNIT, STATE, STATE_ORDER, HEALTH, CELLS, MIX_ORDER, PRESETS, context, chartModel, cardMap, cardParent, drawnTasks, trace } from "./model.js";
import { layoutChart } from "./layout.js";
import { alpha, mix, traceColours, icon, statusGlyph, dots } from "./draw.js";

const TASK = { w: 220, h: 68, kicker: 18 };
const CARD = { w: 268, h: 112 };
const ZOOM_STEP = 1.35;
const MIN_K = 0.2;
const MAX_K = 2.5;
const LIST_LIMIT = 8;
const LEVEL_LABEL = { initiative: "Initiatives", project: "Projects", milestone: "Milestones", issue: "Issues" };
const DEFAULT_LEVEL = { workspace: "milestone", initiative: "project", project: "milestone", milestone: "issue" };
const DEFAULT_PREFS = { hideLanded: false, showUnlinked: false, grouped: false, inspector: true };

const boardSeq = () => recent().filter((e) => /^(task|project|planning|run|overseer)\./.test(e.type ?? "")).reduce((m, e) => Math.max(m, e.seq ?? 0), 0);
const pairKey = (a, b) => `${a}\u0000${b}`;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const article = (w) => ("aeiou".includes(w[0]) ? "an" : "a");
const capital = (w) => w.charAt(0).toUpperCase() + w.slice(1);
const name = (p) => (p ?? "").replace(/^human:/, "");

function stored(key, fallback) {
  try {
    const v = localStorage.getItem(`graph.${key}`);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}
function store(key, value) {
  try {
    localStorage.setItem(`graph.${key}`, JSON.stringify(value));
  } catch {
    // Kept for this session only.
  }
}

// The levels a scope offers, top down; Initiatives only when the board has any.
function levelsOf(scope, hasInitiatives) {
  const all = hasInitiatives ? ["initiative", "project", "milestone", "issue"] : ["project", "milestone", "issue"];
  const first = { workspace: all[0], initiative: "project", project: "milestone", milestone: "issue" }[scope.kind] ?? all[0];
  return all.slice(all.indexOf(first));
}

export default class Graph extends View {
  init(_props, cx) {
    this.cx = cx;
    this.project = stored("project", null);
    this.scope = stored("scope", { kind: "workspace", id: null });
    this.level = stored("level", "milestone");
    this.prefs = { ...DEFAULT_PREFS, ...stored("prefs", {}) };
    this.selection = null;
    this.view = { x: 0, y: 0, k: 1 };
    this.moved = false;
    this.framed = null;
    this.focus = cx.focus_handle();
    this.find = InputState.new({ placeholder: "Find a task or milestone" });
    this.find.on("change", (_, cx2) => cx2.notify());
    this.find.on("submit", (_, cx2) => {
      const first = this.matches?.[0];
      if (first) this.pick(first, cx2);
    });
    // The stage's real size is known only once drawn: look again until it
    // settles, and whenever the window changes it.
    this.ticker = cx.timer.every(400, (acx) => {
      const b = markBounds("graph-stage");
      if (b && (!this.stage || Math.abs(b.width - this.stage.w) > 1 || Math.abs(b.height - this.stage.h) > 1)) acx.notify();
    });
  }

  applyArgs() {
    const a = args("graph");
    const key = JSON.stringify(a);
    if (key === this.applied) return;
    this.applied = key;
    if (a.project) this.project = a.project;
    if (a.scope) this.scope = a.scope;
    if (a.level) this.level = a.level;
    if (a.scope || a.level) this.selection = null;
  }

  // Reads the scope's graph again when the scope or the board changes.
  load(project) {
    const p = { project, ...(this.scope.kind !== "workspace" && this.scope.id !== NO_INITIATIVE ? { root: this.scope.id } : {}) };
    const key = JSON.stringify([p, boardSeq()]);
    if (key === this.key || this.busy) return;
    this.key = key;
    this.busy = true;
    this.cx.spawn(async (cx) => {
      try {
        const [scoped, whole] = await Promise.all([call("planning.graph", p), p.root ? call("planning.graph", { project }) : null]);
        this.data = scoped;
        this.whole = whole ?? scoped;
        this.error = null;
      } catch (e) {
        this.error = `The graph could not be read: ${e}`;
      }
      this.busy = false;
      cx.notify();
    });
  }

  go(scope, level, cx) {
    this.scope = scope;
    this.level = level;
    this.selection = null;
    this.findOpen = false;
    store("scope", scope);
    store("level", level);
    cx.notify();
  }

  setPrefs(patch, cx) {
    this.prefs = { ...this.prefs, ...patch };
    store("prefs", this.prefs);
    cx.notify();
  }

  select(sel, cx) {
    this.selection = sel;
    cx.notify();
  }

  // --- The viewport: world points to stage pixels, `px(v) * k + offset`.

  stageSize() {
    const b = markBounds("graph-stage");
    if (b) return { w: b.width, h: b.height };
    // Before the first paint: the window less the chrome around the stage.
    const v = window.viewport_size();
    return { w: Math.max(200, v.width - px(34) - (this.prefs.inspector ? px(320) : 0)), h: Math.max(200, v.height - px(64) - px(124)) };
  }

  fit(box, maxK = 1) {
    const s = this.stage ?? this.stageSize();
    const pad = px(24);
    const k = Math.max(MIN_K, Math.min(maxK, (s.w - pad * 2) / px(box.w), (s.h - pad * 2) / px(box.h)));
    this.view = { k, x: s.w / 2 - px(box.x + box.w / 2) * k, y: s.h / 2 - px(box.y + box.h / 2) * k };
  }

  zoomAt(factor, at) {
    const { x, y, k } = this.view;
    const nk = Math.max(MIN_K, Math.min(MAX_K, k * factor));
    const s = this.stage ?? this.stageSize();
    const p = at ?? { x: s.w / 2, y: s.h / 2 };
    this.view = { k: nk, x: p.x - ((p.x - x) * nk) / k, y: p.y - ((p.y - y) * nk) / k };
    this.moved = true;
  }

  boxOf(ids) {
    const boxes = ids.map((id) => this.layout?.nodes.get(id)).filter(Boolean);
    if (!boxes.length) return null;
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    const r = Math.max(...boxes.map((b) => b.x + b.w));
    const btm = Math.max(...boxes.map((b) => b.y + b.h));
    return { x: x - 20, y: y - 20, w: r - x + 40, h: btm - y + 40 };
  }

  fitAll() {
    if (!this.layout) return;
    this.fit({ x: 0, y: 0, w: this.layout.width, h: this.layout.height });
    this.moved = false;
  }

  // A pick from Find or the side panel: a task is selected and centred on the
  // Issues level (switching to it, and showing landed or unlinked work when a
  // toggle hides it); a card is selected and centred on its own level.
  pick(m, cx) {
    this.findOpen = false;
    this.find.set_value("");
    if (m.kind === "card") {
      this.selection = { kind: "card", id: m.id };
    } else {
      const chart = this.chart;
      const t = chart?.tasks.get(m.id);
      if (!t) return;
      if (this.level !== "issue") {
        this.level = "issue";
        store("level", "issue");
      }
      const patch = {};
      if (this.prefs.hideLanded && t.state === "landed") patch.hideLanded = false;
      if (!this.prefs.showUnlinked && chart.linked.size > 0 && !chart.linked.has(m.id) && t.state !== "landed") patch.showUnlinked = true;
      if (Object.keys(patch).length) this.setPrefs(patch, cx);
      this.selection = { kind: "task", id: m.id };
    }
    this.focusIds = [m.id];
    this.focusMax = 1;
    cx.notify();
  }

  // A highlight chip: its set selected and framed.
  showSet(id, cx) {
    const preset = PRESETS.find((p) => p.id === id);
    const ids = preset.ids(this.chart);
    this.selection = { kind: "preset", id };
    if (this.level === "issue") {
      const patch = {};
      for (const tid of ids) {
        const t = this.chart.tasks.get(tid);
        if (this.prefs.hideLanded && t.state === "landed") patch.hideLanded = false;
        if (!this.prefs.showUnlinked && this.chart.linked.size > 0 && !this.chart.linked.has(tid)) patch.showUnlinked = true;
      }
      if (Object.keys(patch).length) this.setPrefs(patch, cx);
      this.focusIds = ids;
    } else {
      this.focusIds = [...new Set(ids.map((tid) => this.chart.tasks.get(tid)?.home[this.level]).filter(Boolean))];
    }
    this.focusMax = 0.9;
    cx.notify();
  }

  // A card's way down a level.
  drill(id, cx) {
    const kind = id === NO_INITIATIVE ? "initiative" : this.level;
    const below = kind === "initiative" ? "project" : kind === "project" ? "milestone" : "issue";
    this.go({ kind, id }, below, cx);
  }

  openTask(id) {
    if (id !== NO_INITIATIVE) run("task.open", { project: this.projectId, id });
  }

  render(cx) {
    this.applyArgs();
    const t = theme();
    const tok = t.tokens;
    const root = v_flex().id("graph").size_full().bg(tok.panel).text_color(tok.text).text_size(px(t.text.body));
    const note = (s) => div().px(px(16)).py(px(12)).text_color(tok.muted).child(s);
    if (core().state !== "connected") return root.child(note("The graph appears once a core is connected."));
    const all = projects();
    if (all.length === 0) return root.child(note("No projects yet. Add one with `dispatch-core project add <folder>`."));
    const project = all.find((p) => p.id === this.project) ?? all[0];
    this.projectId = project.id;
    this.load(project.id);
    const g = this.data;
    if (!g) return root.child(this.error ? note(this.error) : note("Reading the graph…"));

    const ctx = context(project.id, overseer().items ?? [], runs({ project: project.id }));
    const chart = chartModel(g, ctx, this.whole ?? g);
    if (this.scope.id === NO_INITIATIVE) {
      for (const [id, task] of chart.tasks) if (task.home.initiative !== NO_INITIATIVE) chart.tasks.delete(id);
      chart.order = chart.order.filter((id) => chart.tasks.has(id));
    }
    this.chart = chart;
    const hasInitiatives = (this.whole ?? g).nodes.some((n) => n.kind === "initiative");
    const levels = levelsOf(this.scope, hasInitiatives);
    if (!levels.includes(this.level)) this.level = DEFAULT_LEVEL[this.scope.kind] ?? levels[0];
    const level = this.level;
    const cards = level === "issue" ? null : cardMap(chart, level, ctx);
    const unit = UNIT[level] ?? null;

    root.child(this.head(t, all, project, levels, hasInitiatives));
    const frame = v_flex().id("graph-frame").relative().flex_1().min_h(0).mx(px(16)).mb(px(16)).rounded(px(t.radius.panel)).border_1().border_color(tok.hairline).bg(tok.panel).overflow_hidden();

    // --- What is drawn, laid out once per shape.
    const drawn = level === "issue" ? drawnTasks(chart, this.prefs) : [];
    const empty = cards ? cards.ids.length === 0 : chart.tasks.size === 0;
    const spec = { nodes: [], edges: [], groups: [] };
    const groups = new Map();
    if (cards) {
      for (const id of cards.ids) {
        const parent = this.prefs.grouped ? cardParent(chart, level, id) : null;
        if (parent) groups.set(parent.id, parent.label);
        spec.nodes.push({ id, w: CARD.w, h: CARD.h, group: parent ? parent.id : null });
      }
      spec.edges = cards.edges.map((e) => ({ id: `${e.from}->${e.to}`, from: e.from, to: e.to }));
    } else {
      const set = new Set(drawn);
      for (const id of drawn) {
        const task = chart.tasks.get(id);
        const gid = this.prefs.grouped ? (task.home.milestone ?? "none") : null;
        if (gid) groups.set(gid, task.milestoneTitle);
        spec.nodes.push({ id, w: TASK.w, h: TASK.h + (this.prefs.grouped ? 0 : TASK.kicker), group: gid });
      }
      spec.edges = chart.edges.filter(([a, b]) => set.has(a) && set.has(b)).map(([a, b]) => ({ id: `${a}->${b}`, from: a, to: b }));
    }
    spec.groups = [...groups].map(([id, label]) => ({ id, label }));
    const specKey = JSON.stringify(spec);
    if (specKey !== this.specKey) {
      this.specKey = specKey;
      this.layout = spec.nodes.length ? layoutChart(spec) : null;
    }
    const layout = this.layout;

    // The view: framed whole when the level, scope or a display choice
    // changes, or the stage changes size while untouched; a pending focus
    // (a pick, a chip) frames its nodes.
    const size = this.stageSize();
    const resized = !this.stage || Math.abs(size.w - this.stage.w) > 1 || Math.abs(size.h - this.stage.h) > 1;
    this.stage = size;
    const framing = JSON.stringify([project.id, this.scope, level, this.prefs.hideLanded, this.prefs.showUnlinked, this.prefs.grouped]);
    if (layout) {
      const focus = this.focusIds ? this.boxOf(this.focusIds) : null;
      if (focus) {
        this.framed = framing;
        this.fit(focus, this.focusMax ?? 1);
        this.focusIds = null;
        this.moved = true;
      } else if (this.framed !== framing || (resized && !this.moved)) {
        this.framed = framing;
        this.fitAll();
      }
    }

    // --- The toolbar.
    const waits = cards ? cards.edges.reduce((s, e) => s + e.count, 0) : chart.edges.length;
    let landed = 0;
    let total = 0;
    for (const task of chart.tasks.values()) {
      if (cards && !task.home[level]) continue;
      total++;
      if (task.state === "landed") landed++;
    }
    const summary = cards
      ? [plural(cards.ids.length, unit.one, unit.many), waits ? `${plural(waits, "wait", "waits")} between them` : null, `${landed}/${total} landed`].filter(Boolean).join(" · ")
      : [plural(chart.tasks.size, "task", "tasks"), plural(chart.edges.length, "wait", "waits"), `${landed}/${total} landed`].join(" · ");
    const findable = drawnTasks(chart, { hideLanded: false, showUnlinked: true });
    frame.child(this.toolbar(t, { chart, cards, unit, summary, empty, findableSet: new Set(findable) }));
    if (empty) {
      frame.child(
        v_flex()
          .flex_1()
          .items_center()
          .justify_center()
          .gap(px(6))
          .child(div().font_weight(600).child(cards ? `No ${unit.many} yet` : "No tasks yet"))
          .child(div().text_color(tok.muted).text_size(px(t.text.small)).child(cards ? `Group tasks under ${unit.many} to see how they wait on each other.` : "Tasks show up here with the waits between them.")),
      );
      return root.child(frame);
    }

    // --- The selection: what lights up, the rest fades.
    const sel = this.resolveSelection(cards, drawn);
    this.selection = sel;
    const hl = this.highlight(sel, chart, cards);

    const body = h_flex().flex_1().min_h(0).items_start();
    body.child(this.stageEl(t, { chart, cards, unit, layout, hl, drawn }));
    if (this.prefs.inspector) body.child(this.inspector(t, { chart, cards, level, unit, sel }));
    frame.child(body);
    if (this.findOpen) frame.child(this.findMenu(t, chart, cards, unit, findable));
    if (this.displayOpen) frame.child(this.displayMenu(t, level));
    return root.child(frame);
  }

  // The page head: the title, the trail back up from a narrowed scope, the
  // project when there are several, and the level tabs.
  head(t, all, project, levels, hasInitiatives) {
    const tok = t.tokens;
    const row = h_flex().flex_none().px(px(16)).pt(px(14)).pb(px(10)).gap(px(12)).items_center();
    row.child(div().text_size(px(17)).font_weight(600).child("Graph"));
    const crumb = (id, label, onClick, on) =>
      div()
        .id(id)
        .relative()
        .text_size(px(t.text.small))
        .text_color(on ? tok.text : tok.muted)
        .cursor_pointer()
        .hover((el) => el.text_color(tok.text))
        .on_click(onClick)
        .child(label)
        .child(Mark.new(id));
    const trail = h_flex().gap(px(6)).items_center().min_w(0);
    if (all.length > 1) {
      for (const p of all) {
        trail.child(
          crumb(`graph-project-${p.id}`, p.name, (_, cx) => {
            this.project = p.id;
            store("project", p.id);
            this.go({ kind: "workspace", id: null }, "milestone", cx);
          }, p.id === project.id),
        );
      }
    }
    if (this.scope.kind !== "workspace") {
      const whole = this.whole ?? this.data;
      const byId = new Map(whole.nodes.map((n) => [n.id, n]));
      const parentOf = new Map(whole.edges.filter((e) => e.kind === "parent").map((e) => [e.to, e.from]));
      const chain = [];
      for (let at = this.scope.id; at; at = parentOf.get(at)) {
        if (chain.includes(at)) break;
        if (at === NO_INITIATIVE || CONTAINERS.includes(byId.get(at)?.kind)) chain.unshift(at);
      }
      const sep = () => div().text_size(px(t.text.small)).text_color(tok.control).child("›");
      if (all.length > 1) trail.child(div().w(px(1)).h(px(14)).mx(px(4)).bg(tok.hairline));
      trail.child(crumb("graph-trail-board", "Whole board", (_, cx) => this.go({ kind: "workspace", id: null }, DEFAULT_LEVEL.workspace, cx), false));
      for (const id of chain) {
        const kind = id === NO_INITIATIVE ? "initiative" : byId.get(id)?.kind;
        if (kind === "initiative" && !hasInitiatives) continue;
        const label = id === NO_INITIATIVE ? "No initiative" : (byId.get(id)?.title ?? id);
        trail.child(sep()).child(crumb(`graph-trail-${id}`, label, (_, cx) => this.go({ kind, id }, DEFAULT_LEVEL[kind], cx), id === this.scope.id));
      }
    }
    row.child(trail).child(div().flex_1());
    const tabs = h_flex().gap(px(16)).items_center();
    for (const l of levels) {
      const on = l === this.level;
      tabs.child(
        div()
          .id(`graph-level-${l}`)
          .relative()
          .flex()
          .items_center()
          .h(px(28))
          .border_b(px(2))
          .border_color(on ? tok.text : tok.panel)
          .text_size(px(t.text.small))
          .font_weight(on ? 500 : 400)
          .text_color(on ? tok.text : tok.muted)
          .cursor_pointer()
          .hover((el) => el.text_color(tok.text))
          .on_click((_, cx) => this.go(this.scope, l, cx))
          .child(LEVEL_LABEL[l])
          .child(Mark.new(`graph-level-${l}`)),
      );
    }
    return row.child(tabs);
  }

  // One dense toolbar: Find, the highlight chips, then the summary, help,
  // Display and the side panel's toggle.
  toolbar(t, { chart, cards, unit, summary, empty, findableSet }) {
    const tok = t.tokens;
    const size = t.text;
    const bar = h_flex().flex_none().min_h(px(44)).pl(px(10)).pr(px(8)).py(px(6)).gap(px(8)).items_center().flex_wrap().border_b_1().border_color(tok.hairline);
    const quiet = (id, children, onClick, pressed) =>
      h_flex()
        .id(id)
        .relative()
        .flex_none()
        .h(px(28))
        .px(px(8))
        .gap(px(6))
        .items_center()
        .rounded(px(t.radius.control))
        .border_1()
        .border_color(pressed ? tok.accent : tok.panel)
        .bg(pressed ? t.tones.accent.soft : tok.panel)
        .text_size(px(size.small))
        .text_color(tok.textSoft)
        .cursor_pointer()
        .hover((el) => el.bg(tok.raised).text_color(tok.text))
        .on_click(onClick)
        .children(children)
        .child(Mark.new(id));
    if (!empty) {
      bar.child(
        quiet("graph-find", [icon("search", 14, tok.textSoft), div().child("Find")], (_, cx) => {
          this.findOpen = !this.findOpen;
          this.displayOpen = false;
          cx.notify();
        }, this.findOpen),
      );
      const chips = h_flex().gap(px(6)).items_center().flex_wrap();
      for (const p of PRESETS) {
        const count = p.ids(chart).filter((id) => findableSet.has(id)).length;
        const pressed = this.selection?.kind === "preset" && this.selection.id === p.id;
        if (count === 0 && !pressed) continue;
        chips.child(
          h_flex()
            .id(`graph-preset-${p.id}`)
            .relative()
            .flex_none()
            .h(px(22))
            .px(px(8))
            .gap(px(4))
            .items_center()
            .rounded(px(4))
            .border_1()
            .border_color(pressed ? tok.accent : tok.hairline)
            .bg(pressed ? t.tones.accent.soft : tok.raised)
            .text_size(px(size.small))
            .text_color(pressed ? tok.accentInk : tok.textSoft)
            .cursor_pointer()
            .hover((el) => el.bg(tok.raisedHover).text_color(tok.text))
            .on_click((_, cx) => (pressed ? this.select(null, cx) : this.showSet(p.id, cx)))
            .child(p.label)
            .child(div().text_color(pressed ? tok.accentInk : tok.muted).child(String(count)))
            .child(Mark.new(`graph-preset-${p.id}`)),
        );
      }
      bar.child(chips);
    }
    bar.child(div().flex_1());
    bar.child(div().id("graph-summary").flex_none().text_size(px(size.small)).text_color(tok.muted).child(summary));
    if (!empty) {
      const keys = "Keys: / find, Esc clear, 0 fit, + − zoom.";
      const how = cards
        ? `Click ${article(unit.one)} ${unit.one} to see its neighbours. Lines turn amber to the ${unit.many} it waits on and teal to the ones it unblocks. The number on a line counts the task waits behind it; click it to list them. Double-click ${article(unit.one)} ${unit.one} to go into it. ${keys}`
        : `Click a task to trace it. Lines turn amber back through everything it waits on and teal forward through everything it unblocks. Double-click a task to open it. ${keys}`;
      bar.child(div().id("graph-help").flex_none().px(px(4)).tooltip(how).child(icon("help", 15, tok.muted)));
      bar.child(
        quiet("graph-display", [icon("sliders", 14, tok.textSoft), div().child("Display")], (_, cx) => {
          this.displayOpen = !this.displayOpen;
          this.findOpen = false;
          cx.notify();
        }, this.displayOpen),
      );
      bar.child(quiet("graph-inspector-toggle", [icon("panel", 15, this.prefs.inspector ? tok.accentInk : tok.textSoft)], (_, cx) => this.setPrefs({ inspector: !this.prefs.inspector }, cx), this.prefs.inspector).px(px(6)));
    }
    return bar;
  }

  // The selection as it stands against the current data: one that no longer
  // names anything drawn reads as none.
  resolveSelection(cards, drawn) {
    const s = this.selection;
    if (!s) return null;
    if (s.kind === "task") return !cards && drawn.includes(s.id) ? s : null;
    if (s.kind === "card") return cards?.titleOf.has(s.id) ? s : null;
    if (s.kind === "link") return cards?.pairs.has(pairKey(s.from, s.to)) ? s : null;
    if (s.kind === "preset") return PRESETS.some((p) => p.id === s.id) ? s : null;
    return null;
  }

  // What lights up for a selection: a task traces everything upstream amber
  // and downstream teal; a card lights its direct neighbours; a link its two
  // ends; a set its members. Everything else fades.
  highlight(sel, chart, cards) {
    const rest = { node: () => null, edge: () => null };
    if (!sel) return rest;
    if (sel.kind === "task") {
      const up = trace(chart, sel.id, "up");
      const down = trace(chart, sel.id, "down");
      return {
        node: (id) => (id === sel.id ? "sel" : up.has(id) ? "up" : down.has(id) ? "down" : "dim"),
        edge: (a, b) => (up.has(a) && (b === sel.id || up.has(b)) ? "up" : down.has(b) && (a === sel.id || down.has(a)) ? "down" : "dim"),
      };
    }
    if (sel.kind === "card") {
      const ins = new Set(cards.edges.filter((e) => e.to === sel.id).map((e) => e.from));
      const outs = new Set(cards.edges.filter((e) => e.from === sel.id).map((e) => e.to));
      return {
        node: (id) => (id === sel.id ? "sel" : ins.has(id) ? "up" : outs.has(id) ? "down" : "dim"),
        edge: (a, b) => (b === sel.id ? "up" : a === sel.id ? "down" : "dim"),
      };
    }
    if (sel.kind === "link") {
      return { node: (id) => (id === sel.from ? "up" : id === sel.to ? "down" : "dim"), edge: (a, b) => (a === sel.from && b === sel.to ? "set" : "dim") };
    }
    const ids = PRESETS.find((p) => p.id === sel.id).ids(chart);
    if (!ids.length) return rest;
    const members = cards ? new Set(ids.map((id) => chart.tasks.get(id)?.home[this.level]).filter(Boolean)) : new Set(ids);
    return { node: (id) => (members.has(id) ? "set" : "dim"), edge: (a, b) => (!cards && members.has(a) && members.has(b) ? "set" : "dim") };
  }

  // The stage: the dotted canvas, the lines under the cards, the zoom
  // controls and the legend; dragged to pan, scrolled or pinched to zoom.
  stageEl(t, { chart, cards, unit, layout, hl, drawn }) {
    const tok = t.tokens;
    const { x: ox, y: oy, k } = this.view;
    const S = (v) => px(v) * k;
    const X = (v) => px(v) * k + ox;
    const Y = (v) => px(v) * k + oy;
    const stage = div()
      .id("graph-stage")
      .relative()
      .flex_1()
      .min_w(0)
      .h_full()
      .overflow_hidden()
      .bg(mix(tok.panel, tok.base, 0.45))
      .track_focus(this.focus)
      .on_key_down((e, cx) => this.key(e, cx))
      .on_mouse_down("left", (e, cx) => {
        this.focus.focus();
        this.press = { x: e.position.x, y: e.position.y, view: { ...this.view } };
        this.dragged = false;
        if (this.findOpen || this.displayOpen) {
          this.findOpen = false;
          this.displayOpen = false;
          cx.notify();
        }
      })
      .on_mouse_move((e, cx) => {
        const p = this.press;
        if (!p) return;
        const dx = e.position.x - p.x;
        const dy = e.position.y - p.y;
        if (!this.dragged && Math.hypot(dx, dy) < 4) return;
        this.dragged = true;
        this.moved = true;
        this.view = { ...p.view, x: p.view.x + dx, y: p.view.y + dy };
        cx.notify();
      })
      .on_mouse_up("left", () => {
        this.press = null;
      })
      .on_scroll_wheel((e, cx) => {
        const dy = e.delta.y || 0;
        if (!dy) return;
        this.zoomAt(Math.exp(dy * 0.0025), e.local_position);
        cx.notify();
      })
      .on_pinch((e, cx) => {
        this.zoomAt(1 + e.delta, e.local_position);
        cx.notify();
      })
      .on_click((_, cx) => {
        if (this.dragged || !this.selection) return;
        this.select(null, cx);
      })
      .accessibility_label(`Chart at ${Math.round(k * 100)}%`)
      .child(Mark.new("graph-stage"));
    const s = this.stage;
    stage.child(dots(s.w, s.h, tok.hairlineStrong));
    if (!layout) return stage;
    const tr = traceColours(t);

    // Frames ("Box by …").
    for (const f of layout.frames) {
      stage.child(
        div()
          .absolute()
          .left(X(f.x))
          .top(Y(f.y))
          .w(S(f.w))
          .h(S(f.h))
          .rounded(S(8))
          .border_1()
          .border_color(tok.hairlineStrong)
          .bg(alpha(tok.panel, 0.7))
          .child(div().absolute().left(S(14)).top(S(12)).text_size(S(12)).font_weight(600).text_color(tok.textSoft).child(f.label)),
      );
    }

    // Lines: one path per colour and weight, arrowheads filled per colour.
    const strokes = new Map();
    const heads = new Map();
    const pills = [];
    const idle = tok.control;
    for (const e of layout.edges) {
      const traced = hl.edge(e.from, e.to);
      let colour = idle;
      let width = 1.3;
      let dashed = false;
      let pill = null;
      if (cards) {
        const count = cards.pairs.get(pairKey(e.from, e.to))?.length ?? 0;
        // Heavier for more waits; heavier still while traced.
        width = 1.2 + Math.min(4, count * 0.55);
        pill = { count, attention: cards.status.get(e.from)?.health === "attention" };
      } else {
        dashed = chart.tasks.get(e.from)?.state === "landed";
      }
      if (traced === "up") colour = tr.up;
      else if (traced === "down") colour = tr.down;
      else if (traced === "set") colour = tok.text;
      else if (traced === "dim") colour = alpha(idle, 0.12);
      if (traced && traced !== "dim") width = cards ? width + 1.2 : traced === "set" ? 2.2 : 2.4;
      const key = `${colour}|${width}|${dashed}`;
      if (!strokes.has(key)) {
        const p = PathBuilder.stroke(S(width));
        if (dashed) p.dash_array([S(4), S(3)]);
        strokes.set(key, { p, colour });
      }
      const path = strokes.get(key).p;
      const pts = e.points.map((q) => ({ x: X(q.x), y: Y(q.y) }));
      path.move_to(pts[0].x, pts[0].y);
      const r = S(6);
      // Rounded corners at each bend, as the old chart's routed lines.
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        if (!b) {
          path.line_to(a.x, a.y);
          break;
        }
        const prev = pts[i - 1];
        const cut = Math.min(r, Math.hypot(a.x - prev.x, a.y - prev.y) / 2, Math.hypot(b.x - a.x, b.y - a.y) / 2);
        path
          .line_to(a.x - Math.sign(a.x - prev.x) * cut, a.y - Math.sign(a.y - prev.y) * cut)
          .curve_to(a.x + Math.sign(b.x - a.x) * cut, a.y + Math.sign(b.y - a.y) * cut, a.x, a.y);
      }
      const end = pts[pts.length - 1];
      const dir = Math.sign(end.x - pts[pts.length - 2].x) || 1;
      const hs = S(traced && traced !== "dim" ? 6 : 7);
      if (!heads.has(colour)) heads.set(colour, PathBuilder.fill());
      heads.get(colour).add_polygon([[end.x, end.y], [end.x - dir * hs, end.y - hs / 2], [end.x - dir * hs, end.y + hs / 2]], true);
      if (pill) pills.push({ e, traced, colour, ...pill });
    }
    const full = (el) => el.absolute().top(0).left(0).w(s.w).h(s.h);
    for (const { p, colour } of strokes.values()) stage.child(full(window.paint_path(p.build(), colour)));
    for (const [colour, p] of heads) stage.child(full(window.paint_path(p.build(), colour)));

    // Count pills on the card lines: neutral, amber from a card that needs
    // attention, the line's colour while traced. A click lists the waits.
    for (const pl of pills) {
      const label = String(pl.count);
      const w = label.length * 7 + 12;
      const traced = pl.traced && pl.traced !== "dim";
      const id = `graph-link-${pl.e.from}-${pl.e.to}`;
      stage.child(
        div()
          .id(id)
          .absolute()
          .left(X(pl.e.labelAt.x - w / 2))
          .top(Y(pl.e.labelAt.y - 9))
          .w(S(w))
          .h(S(18))
          .flex()
          .items_center()
          .justify_center()
          .rounded(S(9))
          .border_1()
          .border_color(traced ? pl.colour : pl.attention ? tok.signal : tok.hairlineStrong)
          .bg(tok.raised)
          .text_size(S(11))
          .font_weight(600)
          .text_color(traced ? pl.colour : pl.attention ? tok.signal : tok.textSoft)
          .opacity(pl.traced === "dim" ? 0.15 : 1)
          .cursor_pointer()
          .tooltip(`${cards.titleOf.get(pl.e.to)} waits on ${cards.titleOf.get(pl.e.from)} ${plural(pl.count, "time", "times")}`)
          .on_click((_, cx) => {
            cx.stop_propagation();
            this.select({ kind: "link", from: pl.e.from, to: pl.e.to }, cx);
          })
          .child(label)
          .child(Mark.new(id)),
      );
    }

    // Cards.
    for (const [id, b] of layout.nodes) {
      const traced = hl.node(id);
      const card = cards ? this.cardNode(t, id, cards, S) : this.taskNode(t, chart.tasks.get(id), S, k);
      const holder = div()
        .id(`graph-node-${id}`)
        .absolute()
        .left(X(b.x))
        .top(Y(b.y))
        .w(S(b.w))
        .h(S(b.h))
        .opacity(traced === "dim" ? 0.18 : 1)
        .cursor_pointer()
        .on_click((e, cx) => {
          cx.stop_propagation();
          if (this.dragged) return;
          if (e.click_count >= 2) {
            if (cards) this.drill(id, cx);
            else this.openTask(id);
            return;
          }
          this.select(cards ? { kind: "card", id } : { kind: "task", id }, cx);
        });
      if (traced === "sel") holder.child(div().absolute().top(-S(4)).left(-S(4)).w(S(b.w + 8)).h(S(b.h + 8)).rounded(S(t.radius.control + 4)).border_2().border_color(tok.text));
      stage.child(holder.child(card).child(Mark.new(`graph-node-${id}`)));
    }

    // Zoom at the top right, the legend at the bottom left.
    const zoomButton = (id, name, label, onClick) =>
      div()
        .id(id)
        .relative()
        .size(px(28))
        .flex()
        .items_center()
        .justify_center()
        .rounded(px(t.radius.control - 2))
        .cursor_pointer()
        .hover((el) => el.bg(tok.raisedHover))
        .tooltip(label)
        .on_click((_, cx) => {
          cx.stop_propagation();
          onClick();
          cx.notify();
        })
        .child(icon(name, 16, tok.textSoft))
        .child(Mark.new(id));
    stage.child(
      v_flex()
        .absolute()
        .top(px(12))
        .right(px(12))
        .p(px(2))
        .gap(px(2))
        .rounded(px(t.radius.control))
        .border_1()
        .border_color(tok.hairline)
        .bg(tok.raised)
        .shadow([{ y: 2, blur: 8, color: alpha("#000000", 0.18) }])
        .child(zoomButton("graph-zoom-in", "plus", "Zoom in (+)", () => this.zoomAt(ZOOM_STEP)))
        .child(zoomButton("graph-zoom-out", "minus", "Zoom out (−)", () => this.zoomAt(1 / ZOOM_STEP)))
        .child(zoomButton("graph-zoom-fit", "fit", "Fit the whole chart (0)", () => this.fitAll())),
    );
    return stage.child(this.legend(t, { chart, cards, unit, drawn, tr }));
  }

  // The legend: the states drawn (Issues), the trace lines, what the pills count.
  legend(t, { chart, cards, unit, drawn, tr }) {
    const tok = t.tokens;
    const row = h_flex()
      .id("graph-legend")
      .absolute()
      .bottom(px(12))
      .left(px(12))
      .px(px(10))
      .py(px(6))
      .gap(px(12))
      .items_center()
      .flex_wrap()
      .rounded(px(t.radius.control))
      .border_1()
      .border_color(tok.hairline)
      .bg(tok.raised)
      .shadow([{ y: 2, blur: 8, color: alpha("#000000", 0.18) }])
      .text_size(px(11))
      .text_color(tok.textSoft);
    const item = (swatch, label) => h_flex().gap(px(6)).items_center().child(swatch).child(label);
    const line = (c) => div().w(px(16)).h(px(2)).bg(c);
    const pill = (attention) =>
      div()
        .flex()
        .items_center()
        .justify_center()
        .min_w(px(20))
        .h(px(14))
        .px(px(4))
        .rounded(px(7))
        .border_1()
        .border_color(attention ? tok.signal : tok.hairlineStrong)
        .bg(tok.panel)
        .text_size(px(10))
        .font_weight(600)
        .text_color(attention ? tok.signal : tok.textSoft)
        .child("2");
    if (!cards) {
      const present = new Set(drawn.map((id) => chart.tasks.get(id).state));
      const both = present.has("blocked") && present.has("draft");
      for (const st of STATE_ORDER) {
        if (!present.has(st) || (both && st === "draft")) continue;
        row.child(item(this.swatch(t, st), st === "blocked" && both ? "Blocked or draft" : STATE[st].label));
      }
    }
    row.child(item(line(tr.up), "Waits on")).child(item(line(tr.down), "Unblocks"));
    if (cards) {
      row.child(item(pill(false), "Task waits"));
      if (cards.edges.some((e) => cards.status.get(e.from)?.health === "attention")) row.child(item(pill(true), `From ${article(unit.one)} ${unit.one} that needs attention`));
    }
    return row.child(div().text_color(tok.muted).child("Drag to pan · scroll to zoom"));
  }

  // A legend swatch: a tiny card in the state's ring and fill.
  swatch(t, state) {
    const tok = t.tokens;
    const tone = STATE[state].tone ? t.tones[STATE[state].tone] : null;
    const el = div().w(px(16)).h(px(10)).rounded(px(3)).border_1();
    if (state === "landed") return el.border_dashed().border_color(tok.hairlineStrong).bg(tok.panel);
    if (state === "ready") return el.border_color(tok.muted).bg(tok.raised);
    return tone ? el.border_color(tone.tone).bg(mix(tok.raised, tone.tone, 0.15)) : el.border_color(tok.hairlineStrong).bg(tok.raised);
  }

  // One container card: title and health, the progress bar by state, done
  // of total with the urgent counts, and what to start next.
  cardNode(t, id, cards, S) {
    const tok = t.tokens;
    const status = cards.status.get(id);
    const { mix: counts, open, next } = cards.mixes.get(id);
    const health = HEALTH[status.health];
    const tone = t.tones[health.tone];
    const finished = status.total > 0 && status.done === status.total;
    const card = v_flex()
      .size_full()
      .p(S(12))
      .gap(S(8))
      .rounded(S(t.radius.control))
      .border_1()
      .border_color(status.health === "attention" ? tok.signal : tok.hairlineStrong)
      .bg(finished ? tok.panel : tok.raised)
      .shadow([{ y: 1, blur: 2, color: alpha("#000000", 0.12) }])
      .overflow_hidden();
    card.child(
      h_flex()
        .gap(S(8))
        .items_center()
        .min_w(0)
        .child(div().flex_1().min_w(0).truncate().text_size(S(13)).font_weight(600).child(cards.titleOf.get(id)))
        .child(div().flex_none().px(S(8)).py(S(1)).rounded(S(9)).bg(tone.soft).text_size(S(11)).text_color(tone.ink).child(health.label)),
    );
    // The bar: one segment per state, sized by its task count, landed first.
    const bar = h_flex().flex_none().w_full().h(S(6)).rounded(S(3)).overflow_hidden().bg(tok.hairline);
    const segColour = { landed: tok.idle, landing: tok.working, review: tok.done, working: tok.working, needYou: tok.signal, failed: tok.failure, ready: alpha(tok.control, 0.45), waiting: null };
    const inner = CARD.w - 24;
    for (const key of MIX_ORDER) {
      if (!counts[key]) continue;
      const seg = div().id(`graph-mix-${id}-${key}`).flex_none().h_full().w(S((inner * counts[key]) / Math.max(1, status.total))).tooltip(`${counts[key]} ${key}`);
      bar.child(segColour[key] ? seg.bg(segColour[key]) : seg);
    }
    card.child(bar);
    const row = h_flex()
      .gap(S(10))
      .items_center()
      .text_size(S(12))
      .child(h_flex().child(div().font_weight(600).child(String(status.done))).child(div().text_color(tok.muted).child(`/${status.total} landed`)))
      .child(div().flex_1());
    for (const c of CELLS) {
      const n = status[c.key];
      if (n) row.child(div().id(`graph-cell-${id}-${c.key}`).font_weight(600).text_color(t.tones[c.tone].ink).tooltip(`${n} ${c.label}`).child(`${c.glyph} ${n}`));
    }
    card.child(row);
    const nextRow = h_flex().mt_auto().gap(S(6)).items_center().min_w(0).text_size(S(12)).text_color(tok.muted);
    if (next) {
      nextRow.child(div().child("Next")).child(div().flex_none().font_family(t.fonts.mono).child(next)).child(div().min_w(0).truncate().text_color(tok.textSoft).child(this.chart.tasks.get(next).title));
    } else {
      nextRow.child(div().min_w(0).truncate().text_color(tok.textSoft).child(finished ? "All landed" : open.length === 0 ? "No open tasks" : `${open.length} open, none ready to start`));
    }
    return card.child(nextRow);
  }

  // One task: its milestone as a kicker, glyph, id and state word, then the
  // title over two lines; tinted by its state's tone.
  taskNode(t, task, S, k) {
    const tok = t.tokens;
    const st = STATE[task.state];
    const tone = st.tone ? t.tones[st.tone] : null;
    const strong = task.state === "need-you" || task.state === "failed";
    const card = v_flex().size_full().px(S(10)).py(S(8)).gap(S(2)).rounded(S(t.radius.control)).overflow_hidden();
    if (task.state === "landed") card.border_1().border_dashed().border_color(tok.hairlineStrong).bg(tok.panel);
    else if (task.state === "ready") card.border_1().border_color(tok.muted).bg(tok.raised);
    else if (tone) (strong ? card.border_2() : card.border_1()).border_color(strong ? tone.tone : tone.line).bg(mix(tok.raised, tone.tone, 0.12));
    else card.border_1().border_color(tok.hairlineStrong).bg(tok.raised);
    if (!this.prefs.grouped) card.child(div().h(S(16)).truncate().text_size(S(11)).text_color(tok.muted).child(task.milestoneTitle));
    card.child(
      h_flex()
        .h(S(16))
        .gap(S(6))
        .items_center()
        .child(statusGlyph(t, task.state, 14 * k))
        .child(div().min_w(0).truncate().font_family(t.fonts.mono).text_size(S(11)).text_color(task.state === "landed" ? tok.control : tok.muted).child(task.id))
        .child(div().flex_1())
        .child(div().flex_none().text_size(S(11)).font_weight(500).text_color(tone ? tone.ink : task.state === "ready" ? tok.textSoft : tok.muted).child(st.label)),
    );
    card.child(div().h(S(34)).overflow_hidden().text_size(S(13)).line_height(1.3).font_weight(500).text_color(task.state === "landed" ? tok.muted : tok.text).child(task.title));
    return card;
  }

  // --- The side panel: what is selected, or the lists worth starting from.

  inspector(t, { chart, cards, level, unit, sel }) {
    const tok = t.tokens;
    const aside = v_flex()
      .id("graph-inspector")
      .flex_none()
      .w(px(320))
      .h_full()
      .p(px(16))
      .gap(px(16))
      .overflow_y_scroll()
      .border_l_1()
      .border_color(tok.hairline)
      .bg(tok.panel);
    const section = (id, label, count, children, dir) => {
      const head = h_flex().gap(px(6)).items_center().text_size(px(t.text.small)).child(div().font_weight(500).text_color(tok.text).child(label));
      if (dir) head.child(div().w(px(14)).h(px(2)).bg(traceColours(t)[dir]));
      if (count !== undefined) head.child(div().text_color(tok.muted).child(String(count)));
      return v_flex().id(id).gap(px(2)).child(head.mb(px(4))).children(children);
    };
    const hint = (s) => div().text_size(px(t.text.small)).line_height(1.45).text_color(tok.muted).child(s);
    const row = (id, noteText) => {
      const task = chart.tasks.get(id);
      return h_flex()
        .id(`graph-row-${id}`)
        .relative()
        .gap(px(6))
        .items_center()
        .px(px(6))
        .py(px(4))
        .mx(px(-6))
        .rounded(px(t.radius.control))
        .text_size(px(t.text.small))
        .cursor_pointer()
        .hover((el) => el.bg(tok.raised))
        .on_click((_, cx) => this.pick({ kind: "task", id }, cx))
        .child(task ? statusGlyph(t, task.state, 12) : div().flex_none().size(px(12)))
        .child(div().flex_none().font_family(t.fonts.mono).text_color(tok.muted).child(id))
        .child(div().min_w(0).truncate().text_color(task ? tok.text : tok.muted).child(task?.title ?? "Not on this chart"))
        .child(noteText ? div().flex_none().text_color(tok.muted).child(noteText) : div())
        .child(Mark.new(`graph-row-${id}`));
    };
    const list = (ids, limit = LIST_LIMIT, note) => {
      const shown = ids.slice(0, limit).map((id, i) => row(id, note?.(i)));
      if (ids.length > limit) shown.push(hint(`+${ids.length - limit} more`));
      return shown;
    };
    const chip = (label, toneName) => {
      const tone = toneName ? t.tones[toneName] : null;
      return h_flex()
        .gap(px(5))
        .items_center()
        .h(px(22))
        .px(px(8))
        .rounded(px(4))
        .border_1()
        .border_color(tok.hairline)
        .bg(tok.raised)
        .text_size(px(t.text.small))
        .text_color(tok.textSoft)
        .child(tone ? div().size(px(6)).rounded(px(3)).bg(tone.tone) : div())
        .child(label);
    };
    const button = (id, label, onClick, kind = "secondary") =>
      div()
        .id(id)
        .relative()
        .flex_none()
        .flex()
        .items_center()
        .h(px(26))
        .px(px(10))
        .rounded(px(t.radius.control))
        .text_size(px(t.text.small))
        .font_weight(500)
        .cursor_pointer()
        .border_1()
        .border_color(kind === "primary" ? tok.accent : kind === "quiet" ? tok.panel : tok.hairlineStrong)
        .bg(kind === "primary" ? tok.accent : kind === "quiet" ? tok.panel : tok.raised)
        .text_color(kind === "primary" ? tok.onAccent : kind === "quiet" ? tok.textSoft : tok.text)
        .hover((el) => (kind === "primary" ? el.opacity(0.9) : el.bg(tok.raisedHover)))
        .on_click(onClick)
        .child(label)
        .child(Mark.new(id));
    const frameOf = (kicker, title, meta, actions) => {
      const out = v_flex().gap(px(10));
      out.child(v_flex().gap(px(4)).child(div().text_size(px(t.text.small)).text_color(tok.muted).child(kicker)).child(div().text_size(px(15)).font_weight(600).child(title)));
      if (meta.length) out.child(h_flex().gap(px(6)).flex_wrap().children(meta));
      if (actions.length) out.child(h_flex().gap(px(6)).flex_wrap().items_center().children(actions));
      return out;
    };
    const clear = button("graph-clear", "Clear", (_, cx) => this.select(null, cx), "quiet");

    if (sel?.kind === "task") {
      const task = chart.tasks.get(sel.id);
      const up = trace(chart, sel.id, "up");
      const down = trace(chart, sel.id, "down");
      const blockers = chart.blockersOf.get(sel.id) ?? [];
      const dependents = chart.dependentsOf.get(sel.id) ?? [];
      const hidden = chart.hiddenBlockersOf.get(sel.id) ?? [];
      const openUp = [...up].filter((x) => chart.tasks.get(x)?.state !== "landed").length;
      const st = STATE[task.state];
      aside.child(
        frameOf(
          task.milestoneTitle,
          `${task.id} ${task.title}`,
          [chip(st.label, st.tone), chip(task.status), task.assignee ? chip(name(task.assignee)) : null].filter(Boolean),
          [
            button("graph-open", "Open task", () => this.openTask(sel.id), "primary"),
            button("graph-fit-chain", "Fit its chain", (_, cx) => {
              this.focusIds = [...up, ...down, sel.id];
              this.focusMax = 1;
              cx.notify();
            }),
            clear,
          ],
        ),
      );
      const upKids = list(blockers);
      if (!blockers.length && !hidden.length) upKids.push(hint(task.state === "landed" ? "Nothing." : "Nothing. It can start whenever someone picks it up."));
      if (hidden.length) upKids.push(hint(`Also waits on ${hidden.join(", ")}, outside this view.`));
      if (up.size > blockers.length) upKids.push(hint(`${up.size} tasks upstream in all, ${openUp} still open.`));
      aside.child(section("graph-waits-on", "Waits on", blockers.length, upKids, "up"));
      const downKids = list(dependents);
      if (!dependents.length) downKids.push(hint("Nothing waits on it."));
      if (down.size > dependents.length) downKids.push(hint(`${down.size} tasks downstream in all.`));
      return aside.child(section("graph-unblocks", "Unblocks", dependents.length, downKids, "down"));
    }

    if (sel?.kind === "card") {
      const id = sel.id;
      const status = cards.status.get(id);
      const health = HEALTH[status.health];
      const { open } = cards.mixes.get(id);
      const openSet = new Set(open);
      const taskIds = [...open, ...cards.childrenOf.get(id).filter((x) => !openSet.has(x))];
      aside.child(
        frameOf(
          capital(unit.one),
          cards.titleOf.get(id),
          [chip(`${status.done}/${status.total} landed`), chip(health.label, health.tone)],
          [button("graph-drill", unit.drill, (_, cx) => this.drill(id, cx), "primary"), id === NO_INITIATIVE ? null : button("graph-open", `Open ${unit.one}`, () => this.openTask(id)), clear].filter(Boolean),
        ),
      );
      const links = (dir) =>
        cards.edges
          .filter((e) => (dir === "up" ? e.to === id : e.from === id))
          .map((e) => {
            const other = dir === "up" ? e.from : e.to;
            const pairs = cards.pairs.get(pairKey(e.from, e.to)) ?? [];
            return v_flex()
              .gap(px(2))
              .child(
                h_flex()
                  .id(`graph-neighbour-${other}`)
                  .gap(px(6))
                  .px(px(6))
                  .py(px(4))
                  .mx(px(-6))
                  .rounded(px(t.radius.control))
                  .text_size(px(t.text.small))
                  .cursor_pointer()
                  .hover((el) => el.bg(tok.raised))
                  .on_click((_, cx) => {
                    this.selection = { kind: "card", id: other };
                    this.focusIds = [other];
                    cx.notify();
                  })
                  .child(div().min_w(0).truncate().font_weight(500).child(cards.titleOf.get(other)))
                  .child(div().text_color(tok.muted).child(plural(pairs.length, "wait", "waits"))),
              )
              .children(pairs.map(([from, to]) => row(to, `waits on ${from}`)));
          });
      const ups = links("up");
      const downs = links("down");
      if (ups.length) aside.child(section("graph-waits-on", "Waits on", ups.length, ups, "up"));
      if (downs.length) aside.child(section("graph-unblocks", "Unblocks", downs.length, downs, "down"));
      return aside.child(section("graph-tasks", "Tasks", taskIds.length, taskIds.length ? list(taskIds, 12) : [hint("No tasks yet.")]));
    }

    if (sel?.kind === "link") {
      const pairs = cards.pairs.get(pairKey(sel.from, sel.to)) ?? [];
      aside.child(frameOf(`${capital(unit.one)} link`, `${cards.titleOf.get(sel.to)} waits on ${cards.titleOf.get(sel.from)}`, [], [clear]));
      return aside.child(section("graph-task-waits", "Task waits", pairs.length, pairs.map(([from, to]) => row(to, `waits on ${from}`))));
    }

    if (sel?.kind === "preset") {
      const preset = PRESETS.find((p) => p.id === sel.id);
      const ids = preset.ids(chart);
      aside.child(frameOf("Highlighted", `${preset.label} · ${ids.length}`, [], [clear]));
      aside.child(hint(preset.blurb));
      return aside.child(v_flex().gap(px(2)).children(ids.length ? list(ids, 40) : [hint("Nothing right now.")]));
    }

    aside.child(section("graph-chain", "Longest open chain", chart.longestChain.length, chart.longestChain.length ? list(chart.longestChain, 12, (i) => String(i + 1)) : [hint("No open task waits on another.")]));
    if (chart.readyNow.length) aside.child(section("graph-ready", "Ready to start", chart.readyNow.length, list(chart.readyNow)));
    if (chart.needsYou.length) aside.child(section("graph-needs-you", "Needs you", chart.needsYou.length, list(chart.needsYou)));
    const hiddenUnlinked = level === "issue" && !this.prefs.showUnlinked && chart.linked.size > 0 ? chart.unlinkedOpen.length : 0;
    if (hiddenUnlinked) {
      aside.child(
        section("graph-unlinked", "Not on the chart", hiddenUnlinked, [
          hint("Open tasks with no waits either way are left off so the chains stay readable."),
          h_flex().mt(px(6)).child(button("graph-show-unlinked", "Show unlinked tasks", (_, cx) => this.setPrefs({ showUnlinked: true }, cx))),
        ]),
      );
    }
    return aside;
  }

  // Find: a box over the chart listing the cards and tasks that match; a pick
  // selects and centres it, Enter takes the first.
  findMenu(t, chart, cards, unit, findable) {
    const tok = t.tokens;
    const q = this.find.value().trim().toLowerCase();
    const matches = [];
    if (cards) for (const id of cards.ids) if (!q || cards.titleOf.get(id).toLowerCase().includes(q)) matches.push({ kind: "card", id, label: cards.titleOf.get(id) });
    for (const id of findable) {
      const task = chart.tasks.get(id);
      if (!q || task.title.toLowerCase().includes(q) || id.toLowerCase().includes(q) || task.milestoneTitle.toLowerCase().includes(q)) matches.push({ kind: "task", id, label: task.title });
    }
    this.matches = matches;
    const box = v_flex()
      .id("graph-find-menu")
      .absolute()
      .top(px(42))
      .left(px(8))
      .w(px(340))
      .max_h(px(380))
      .p(px(6))
      .gap(px(2))
      .rounded(px(t.radius.control + 2))
      .border_1()
      .border_color(tok.hairlineStrong)
      .bg(tok.raised)
      .shadow([{ y: 8, blur: 24, color: alpha("#000000", 0.3) }])
      // Presses here stay here: the stage beneath would take them as its own.
      .on_mouse_down("left", (_, cx) => cx.stop_propagation())
      .on_key_down((e, cx) => {
        if (e.key === "escape") {
          this.findOpen = false;
          cx.notify();
        }
      });
    box.child(div().id("graph-find-input").relative().child(Input.new(this.find)).child(Mark.new("graph-find-input")));
    if (!matches.length) return box.child(div().px(px(8)).py(px(8)).text_size(px(t.text.small)).text_color(tok.muted).child("Nothing on this chart matches."));
    const list = v_flex().id("graph-find-list").gap(px(1)).overflow_y_scroll();
    let group = null;
    for (const m of matches.slice(0, 40)) {
      const g = m.kind === "card" ? capital(unit.many) : "Tasks";
      if (g !== group) {
        group = g;
        list.child(div().px(px(8)).pt(px(6)).pb(px(2)).text_size(px(11)).text_color(tok.muted).child(g));
      }
      const task = m.kind === "task" ? chart.tasks.get(m.id) : null;
      list.child(
        h_flex()
          .id(`graph-find-${m.id}`)
          .relative()
          .gap(px(8))
          .items_center()
          .px(px(8))
          .h(px(28))
          .rounded(px(t.radius.control))
          .text_size(px(t.text.small))
          .cursor_pointer()
          .hover((el) => el.bg(tok.raisedHover))
          .on_click((_, cx) => this.pick(m, cx))
          .child(task ? statusGlyph(t, task.state, 12) : div())
          .child(div().flex_1().min_w(0).truncate().child(m.label))
          .child(task ? div().flex_none().font_family(t.fonts.mono).text_color(tok.muted).child(m.id) : div())
          .child(Mark.new(`graph-find-${m.id}`)),
      );
    }
    return box.child(list);
  }

  // Display: what the chart draws, remembered per window.
  displayMenu(t, level) {
    const tok = t.tokens;
    const box = v_flex()
      .id("graph-display-menu")
      .absolute()
      .top(px(42))
      .right(px(8))
      .w(px(240))
      .p(px(12))
      .gap(px(12))
      .rounded(px(t.radius.control + 2))
      .border_1()
      .border_color(tok.hairlineStrong)
      .bg(tok.raised)
      .shadow([{ y: 8, blur: 24, color: alpha("#000000", 0.3) }])
      // Presses here stay here: the stage beneath would take them as its own.
      .on_mouse_down("left", (_, cx) => cx.stop_propagation());
    const toggle = (key, label) => {
      const on = this.prefs[key];
      return h_flex()
        .id(`graph-pref-${key}`)
        .relative()
        .gap(px(10))
        .items_center()
        .text_size(px(t.text.small))
        .cursor_pointer()
        .on_click((_, cx) => this.setPrefs({ [key]: !on }, cx))
        .child(
          div()
            .flex_none()
            .w(px(28))
            .h(px(16))
            .p(px(2))
            .rounded(px(8))
            .bg(on ? tok.accent : tok.hairlineStrong)
            .child(div().size(px(12)).rounded(px(6)).bg(tok.onAccent).ml(on ? px(12) : px(0))),
        )
        .child(label)
        .child(Mark.new(`graph-pref-${key}`));
    };
    if (level === "issue") box.child(toggle("hideLanded", "Hide landed tasks")).child(toggle("showUnlinked", "Show unlinked tasks"));
    const parent = { issue: "milestone", milestone: "project", project: "initiative" }[level];
    return parent ? box.child(toggle("grouped", `Box by ${parent}`)) : box.child(div().text_size(px(t.text.small)).text_color(tok.muted).child("Initiatives are the top level."));
  }

  // The chart's keys while it has focus: / find, Esc clear, 0 fit, + − zoom.
  key(e, cx) {
    if (e.modifiers?.platform || e.modifiers?.control || e.modifiers?.alt) return;
    const k = e.key;
    if (k === "/") this.findOpen = true;
    else if (k === "escape") {
      this.selection = null;
      this.findOpen = false;
      this.displayOpen = false;
    } else if (k === "0") this.fitAll();
    else if (k === "+" || k === "=") this.zoomAt(ZOOM_STEP);
    else if (k === "-") this.zoomAt(1 / ZOOM_STEP);
    else return;
    cx.notify();
  }
}
