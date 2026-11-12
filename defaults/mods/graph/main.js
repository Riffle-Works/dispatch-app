// The dependency graph (`planning.graph`): containers on the left
// (initiatives, projects, milestones), then open tasks in the layers the core
// computes, left to right in the order they can go; work on a cycle and work
// already closed after. Blocking edges are solid, parent edges dashed, a
// cycle's edges in the failure tone; tasks outside the scope are faded.
// Scroll both ways for a big board; click a card to open it.
// `panel.show {mod: "graph", args: {project, root, structure}}` opens it on any.

import { View, div, PathBuilder } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { projects, tasks, core, args, recent, theme, settings, px, run, call } from "dispatch";

const VIEWS = [["week", "My week"], ["allocation", "Allocation"], ["projects", "Projects"], ["timeline", "Timeline"], ["graph", "Graph"]];
const KINDS = ["initiative", "project", "milestone"];
const CARD_W = 224;
const CARD_H = 58;
const GAP_X = 72;
const GAP_Y = 14;
const PAD = 24;

const name = (p) => (p ?? "").replace(/^human:/, "");
const boardSeq = () => recent().filter((e) => /^(task|project|planning)\./.test(e.type ?? "")).reduce((m, e) => Math.max(m, e.seq ?? 0), 0);

// Columns of node ids, left to right: each container kind, then the core's
// layers of open tasks, then tasks on a cycle, then the rest (closed work).
// Within a column, nodes sit near the nodes that point at them.
function columns(g, structure) {
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const cols = [];
  if (structure) for (const k of KINDS) cols.push({ label: `${k}s`, ids: g.nodes.filter((n) => n.kind === k).map((n) => n.id) });
  for (const [i, layer] of g.layers.entries()) cols.push({ label: i === 0 ? "ready to start" : `after ${i}`, ids: [...layer] });
  const placed = new Set(cols.flatMap((c) => c.ids));
  const isTask = (n) => !KINDS.includes(n.kind);
  const cycle = g.nodes.filter((n) => isTask(n) && n.onCycle && !placed.has(n.id)).map((n) => n.id);
  cycle.forEach((id) => placed.add(id));
  const rest = g.nodes.filter((n) => isTask(n) && !placed.has(n.id)).map((n) => n.id);
  if (cycle.length) cols.push({ label: "on a cycle", ids: cycle });
  if (rest.length) cols.push({ label: "closed", ids: rest });
  const into = new Map();
  for (const e of g.edges) if (byId.has(e.from) && byId.has(e.to)) into.set(e.to, [...(into.get(e.to) ?? []), e.from]);
  const row = new Map();
  for (const c of cols) {
    const score = (id) => {
      const ys = (into.get(id) ?? []).filter((f) => row.has(f)).map((f) => row.get(f));
      return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : Number.MAX_SAFE_INTEGER;
    };
    c.ids.sort((a, b) => score(a) - score(b) || a.localeCompare(b));
    c.ids.forEach((id, i) => row.set(id, i));
  }
  return cols.filter((c) => c.ids.length);
}

export default class Graph extends View {
  init(_props, cx) {
    this.cx = cx;
    this.project = localStorage.getItem("graph.project");
    this.root = localStorage.getItem("graph.root");
    this.structure = localStorage.getItem("graph.structure") !== "off";
  }

  applyArgs() {
    const a = args("graph");
    const key = JSON.stringify(a);
    if (key === this.applied) return;
    this.applied = key;
    if (a.project) this.project = a.project;
    if ("root" in a) this.root = a.root;
    if ("structure" in a) this.structure = !!a.structure;
  }

  // Reads the graph again when the scope or the board changes.
  load(project) {
    const p = { project, ...(this.root ? { root: this.root } : {}) };
    const key = JSON.stringify([p, boardSeq()]);
    if (key === this.key || this.busy) return;
    this.key = key;
    this.busy = true;
    this.cx.spawn(async (cx) => {
      try {
        this.data = await call("planning.graph", p);
        this.error = null;
      } catch (e) {
        this.error = `The graph could not be read: ${e}`;
      }
      this.busy = false;
      cx.notify();
    });
  }

  set(key, value, cx) {
    this[key] = value;
    if (key === "root") value ? localStorage.setItem("graph.root", value) : localStorage.removeItem("graph.root");
    if (key === "structure") localStorage.setItem("graph.structure", value ? "on" : "off");
    cx.notify();
  }

  render(cx) {
    this.applyArgs();
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const mono = t.fonts.mono;
    const root = v_flex().size_full().bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    const note = (s) => div().px(px(16)).py(px(12)).text_color(tok.muted).child(s);
    if (core().state !== "connected") return root.child(note("The graph appears once a core is connected."));
    const all = projects();
    if (all.length === 0) return root.child(note("No projects yet. Add one with `dispatch-core project add <folder>`."));
    const project = all.find((p) => p.id === this.project) ?? all[0];
    this.load(project.id);
    root.child(nav(t, "graph", project, all, (p, cx) => {
      this.project = p;
      this.root = null;
      localStorage.setItem("graph.project", p);
      localStorage.removeItem("graph.root");
      cx.notify();
    }));
    const g = this.data;
    if (!g) return root.child(this.error ? note(this.error) : note("Reading the graph…"));

    // --- Scope (the whole board, or one project or milestone) and structure.
    const scopes = tasks({ project: project.id }).filter((x) => ["project", "milestone"].includes(x.fields.kind));
    const control = (id, label, on, onClick) =>
      div()
        .id(id)
        .flex_none()
        .h(px(26))
        .px(px(10))
        .flex()
        .items_center()
        .rounded(px(t.radius.control))
        .text_size(px(size.small))
        .cursor_pointer()
        .border_1()
        .border_color(on ? tok.accent : tok.hairlineStrong)
        .bg(on ? t.tones.accent.soft : tok.panel)
        .text_color(on ? tok.accentInk : tok.textSoft)
        .hover((el) => el.bg(tok.raised))
        .on_click(onClick)
        .child(label);
    const open = g.nodes.filter((n) => !KINDS.includes(n.kind) && n.layer !== null).length;
    const bar = h_flex().px(px(16)).py(px(8)).gap(px(6)).items_center().flex_wrap().border_b_1().border_color(tok.hairline);
    bar.child(div().mr(px(6)).text_size(px(size.heading)).font_weight(600).child("Graph"));
    bar.child(control("scope-all", "Whole board", !this.root, (_, cx) => this.set("root", null, cx)));
    for (const s of scopes) bar.child(control(`scope-${s.id}`, s.fields.title ?? s.id, this.root === s.id, (_, cx) => this.set("root", s.id, cx)));
    bar.child(div().flex_1());
    bar.child(control("structure", this.structure ? "Structure shown" : "Structure hidden", this.structure, (_, cx) => this.set("structure", !this.structure, cx)));
    bar.child(
      div()
        .ml(px(8))
        .font_family(mono)
        .text_size(px(size.small))
        .text_color(g.cycles.length ? t.tones.failure.ink : tok.muted)
        .child(`${open} open · ${g.layers.length} layer${g.layers.length === 1 ? "" : "s"} · ${g.cycles.length} cycle${g.cycles.length === 1 ? "" : "s"}`),
    );
    root.child(bar);
    if (this.error) root.child(note(this.error));
    if (g.nodes.length === 0) return root.child(note("Nothing on the board yet."));

    // --- Place every card, then draw the edges beneath them.
    const cols = columns(g, this.structure);
    const at = new Map();
    cols.forEach((c, ci) => c.ids.forEach((id, ri) => at.set(id, { x: px(PAD + ci * (CARD_W + GAP_X)), y: px(PAD + 26 + ri * (CARD_H + GAP_Y)) })));
    const W = px(CARD_W);
    const H = px(CARD_H);
    const width = px(PAD * 2 + cols.length * (CARD_W + GAP_X));
    const height = px(PAD * 2 + 26 + Math.max(...cols.map((c) => c.ids.length)) * (CARD_H + GAP_Y));
    const kinds = { parent: PathBuilder.stroke(px(1)).dash_array([px(4), px(4)]), blocks: PathBuilder.stroke(px(1.5)), done: PathBuilder.stroke(px(1)), cycle: PathBuilder.stroke(px(2)) };
    const used = new Set();
    for (const e of g.edges) {
      const a = at.get(e.from);
      const b = at.get(e.to);
      if (!a || !b) continue;
      const k = e.onCycle ? "cycle" : e.kind === "parent" ? "parent" : e.resolved ? "done" : "blocks";
      used.add(k);
      const p = kinds[k];
      if (b.x > a.x) {
        const x1 = a.x + W;
        const y1 = a.y + H / 2;
        const mid = (x1 + b.x) / 2;
        p.move_to(x1, y1).cubic_bezier_to(b.x, b.y + H / 2, mid, y1, mid, b.y + H / 2);
      } else {
        // Same column or backwards (a cycle): loop out to the right and back.
        const x1 = a.x + W;
        const out = px(36);
        p.move_to(x1, a.y + H / 2).cubic_bezier_to(b.x + W, b.y + H / 2, x1 + out, a.y + H / 2, b.x + W + out, b.y + H / 2);
      }
    }
    const ink = { parent: tok.hairlineStrong, blocks: tok.textSoft, done: tok.hairlineStrong, cycle: t.tones.failure.tone };
    const canvas = div().relative().w(width).h(height);
    for (const k of Object.keys(kinds)) if (used.has(k)) canvas.child(window.paint_path(kinds[k].build(), ink[k]).absolute().top(0).left(0).w(width).h(height));
    cols.forEach((c, ci) =>
      canvas.child(div().absolute().top(px(PAD)).left(px(PAD + ci * (CARD_W + GAP_X))).text_size(px(size.small)).text_color(tok.muted).child(c.label)),
    );
    const byId = new Map(g.nodes.map((n) => [n.id, n]));
    for (const [id, p] of at) {
      const n = byId.get(id);
      const st = t.tones[t.status[n.status] ?? "idle"];
      const isContainer = KINDS.includes(n.kind);
      const facts = [isContainer ? n.kind : n.id, n.assignee ? name(n.assignee) : null, n.estimate !== null && n.estimate !== undefined ? `${n.estimate} pt` : null].filter(Boolean).join(" · ");
      canvas.child(
        v_flex()
          .id(`node-${id}`)
          .absolute()
          .top(p.y)
          .left(p.x)
          .w(W)
          .h(H)
          .px(px(10))
          .py(px(6))
          .gap(px(2))
          .justify_center()
          .rounded(px(t.radius.control))
          .bg(isContainer ? tok.base : tok.panel)
          .border_1()
          .border_color(n.onCycle ? t.tones.failure.tone : tok.hairlineStrong)
          .opacity(n.external ? 0.45 : 1)
          .cursor_pointer()
          .hover((el) => el.bg(tok.raised))
          .tooltip(`${n.title} (${n.status}${n.external ? ", outside this scope" : ""}${n.onCycle ? ", on a cycle" : ""})`)
          .on_click(() => run("task.open", { project: project.id, id }))
          .child(
            h_flex()
              .gap(px(6))
              .items_center()
              .child(div().flex_none().size(px(8)).rounded(px(4)).bg(st.tone))
              .child(div().min_w(0).truncate().font_weight(isContainer ? 600 : 500).text_size(px(size.small)).child(n.title)),
          )
          .child(
            h_flex()
              .gap(px(6))
              .text_size(px(size.small))
              .child(div().min_w(0).truncate().font_family(isContainer ? t.fonts.ui : mono).text_color(tok.muted).child(facts))
              .child(div().flex_1())
              .child(div().flex_none().text_color(n.onCycle ? t.tones.failure.ink : st.ink).child(n.onCycle ? "cycle" : n.status)),
          ),
      );
    }
    const legend = h_flex().px(px(16)).py(px(6)).gap(px(16)).text_size(px(size.small)).text_color(tok.muted).border_t_1().border_color(tok.hairline);
    const key = (k, label, dashed) =>
      h_flex()
        .gap(px(6))
        .items_center()
        .child((dashed ? div().w(px(18)).h(px(0)).border_t_1().border_dashed() : div().w(px(18)).h(px(2))).border_color(ink[k]).bg(dashed ? tok.panel : ink[k]))
        .child(label);
    legend.child(key("blocks", "blocks")).child(key("parent", "parent", true)).child(key("done", "blocker done")).child(key("cycle", "cycle")).child(div().child("faded: outside the scope"));
    return root.child(div().id("graph-canvas").flex_1().min_h(0).overflow_scroll().bg(tok.panel).child(canvas)).child(legend);
  }
}
// The planning views as tabs, the project when there are several, and
// Expand or Close as on a task's page.
function nav(t, current, project, all, pick) {
  const tok = t.tokens;
  const size = t.text;
  const expanded = settings().layout === "focus";
  const row = h_flex().flex_none().px(px(16)).items_center().border_b_1().border_color(tok.hairline);
  for (const [m, label] of VIEWS) {
    const on = m === current;
    row.child(
      div()
        .id(`view-${m}`)
        .flex()
        .items_center()
        .h(px(44))
        .px(px(4))
        .mr(px(12))
        .border_b(px(2))
        .border_color(on ? tok.accent : tok.panel)
        .font_weight(on ? 600 : 500)
        .text_color(on ? tok.text : tok.muted)
        .cursor_pointer()
        .hover((el) => el.text_color(tok.text))
        .on_click(() => run("panel.show", { mod: m, args: { project: project.id } }))
        .child(label),
    );
  }
  row.child(div().flex_1());
  const control = (id, label, onClick) =>
    div()
      .id(id)
      .flex_none()
      .px(px(8))
      .h(px(24))
      .flex()
      .items_center()
      .rounded(px(t.radius.control))
      .text_size(px(size.small))
      .cursor_pointer()
      .text_color(tok.textSoft)
      .hover((el) => el.bg(tok.raised).text_color(tok.text))
      .on_click(onClick)
      .child(label);
  if (all.length > 1) {
    for (const p of all) {
      const on = p.id === project.id;
      row.child(control(`project-${p.id}`, p.name, (_, cx) => pick(p.id, cx)).text_color(on ? tok.text : tok.muted).font_weight(on ? 600 : 400));
    }
    row.child(div().w(px(1)).h(px(16)).mx(px(8)).bg(tok.hairline));
  }
  return row
    .child(control("expand", expanded ? "Collapse" : "Expand", () => run("layout.use", { name: expanded ? "default" : "focus" })))
    .child(control("close", "Close", () => run("panel.show", { mod: "overseer" })));
}
