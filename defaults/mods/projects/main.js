// Projects: every project and its milestones by initiative, with lead,
// dates, standing and why (`planning.progress`), progress, and each
// milestone's rubric gaps (`planning.rubric`); the planning audit's warnings
// (`planning.audit`) at the side. Click any row to open it.
// `panel.show {mod: "projects", args: {project, today}}` opens it on any.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { projects, core, args, recent, theme, settings, px, run, call } from "dispatch";

const VIEWS = [["week", "My week"], ["allocation", "Allocation"], ["projects", "Projects"], ["timeline", "Timeline"], ["graph", "Graph"]];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const HEALTH = { on_track: ["on track", "done"], at_risk: ["at risk", "signal"], overdue: ["overdue", "failure"], unscheduled: ["no date", "idle"], complete: ["complete", "done"], empty: ["no tasks", "idle"] };
const REASONS = { unassigned_open: "open work with nobody on it", stalled: "nothing moved lately", behind_pace: "behind pace" };
const GAPS = { no_target_date: "target date", no_done_means: "done means…", no_project_lead: "project lead", no_tasks: "tasks" };
const WARNINGS = { slipping: "Slipping", cycle: "Cycle", over_allocated: "Over capacity", blocked_chain: "Blocked chain", due_after_container: "Due after its container", no_lead: "No lead", invalid_milestone: "Next milestone incomplete", missing_estimate: "Missing estimates", unplanned: "In no milestone", no_capacity: "No capacity set" };

const day = (s) => (s ? `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}` : "");
const name = (p) => (p ?? "").replace(/^human:/, "");
function left(n) {
  if (n === null || n === undefined) return "";
  if (n < 0) return `${-n}d overdue`;
  return n === 0 ? "due today" : `${n}d left`;
}
const boardSeq = () => recent().filter((e) => /^(task|project|planning)\./.test(e.type ?? "")).reduce((m, e) => Math.max(m, e.seq ?? 0), 0);

export default class Projects extends View {
  init(_props, cx) {
    this.cx = cx;
    this.project = localStorage.getItem("projects.project");
  }

  applyArgs() {
    const a = args("projects");
    const key = JSON.stringify(a);
    if (key === this.applied) return;
    this.applied = key;
    if (a.project) this.project = a.project;
    this.today = a.today ?? null;
  }

  // Reads progress, the rubric and the audit again when the board changes.
  load(project) {
    const p = { project, ...(this.today ? { today: this.today } : {}) };
    const key = JSON.stringify([p, boardSeq()]);
    if (key === this.key || this.busy) return;
    this.key = key;
    this.busy = true;
    this.cx.spawn(async (cx) => {
      try {
        const [progress, rubric, audit] = await Promise.all([call("planning.progress", p), call("planning.rubric", p), call("planning.audit", p)]);
        this.data = { progress, rubric, audit };
        this.error = null;
      } catch (e) {
        this.error = `The projects could not be read: ${e}`;
      }
      this.busy = false;
      cx.notify();
    });
  }

  render(cx) {
    this.applyArgs();
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const mono = t.fonts.mono;
    const root = v_flex().size_full().bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    const note = (s) => div().px(px(16)).py(px(12)).text_color(tok.muted).child(s);
    if (core().state !== "connected") return root.child(note("Projects appear once a core is connected."));
    const all = projects();
    if (all.length === 0) return root.child(note("No projects yet. Add one with `dispatch-core project add <folder>`."));
    const project = all.find((p) => p.id === this.project) ?? all[0];
    this.load(project.id);
    root.child(nav(t, "projects", project, all, (p, cx) => {
      this.project = p;
      localStorage.setItem("projects.project", p);
      cx.notify();
    }));
    if (!this.data) return root.child(this.error ? note(this.error) : note("Reading the projects…"));
    const { progress, rubric, audit } = this.data;
    const containers = progress.containers;
    const gaps = new Map(rubric.milestones.map((m) => [m.id, m.rubric]));
    const open = (id) => () => run("task.open", { project: project.id, id });
    const projs = containers.filter((c) => c.kind === "project");
    const risky = projs.filter((c) => ["at_risk", "overdue"].includes(c.assessment.status) || containers.some((m) => m.project === c.id && ["at_risk", "overdue"].includes(m.assessment.status))).length;

    // --- One row: a project (bold, with lead and span) or a milestone under it.
    const health = (a) => {
      const [words, toneName] = HEALTH[a.status] ?? [a.status, "idle"];
      const tn = t.tones[toneName];
      return h_flex()
        .gap(px(6))
        .items_center()
        .min_w(0)
        .child(div().flex_none().size(px(8)).rounded(px(4)).bg(tn.tone))
        .child(div().flex_none().text_size(px(size.small)).text_color(tn.ink).child(words))
        .children(a.reasons.length ? [div().min_w(0).truncate().text_size(px(size.small)).text_color(tok.muted).child(a.reasons.map((r) => REASONS[r] ?? r).join(", "))] : []);
    };
    const meter = (pr) => {
      const share = pr.scope ? pr.completed / pr.scope : 0;
      return h_flex()
        .gap(px(8))
        .items_center()
        .child(div().w(px(80)).h(px(4)).rounded(px(2)).bg(tok.hairlineStrong).overflow_hidden().child(div().h_full().w(`${Math.round(share * 100)}%`).bg(t.tones.done.tone)))
        .child(div().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(`${pr.completed}/${pr.scope}`));
    };
    const row = (c, isProject) => {
      const a = c.assessment;
      const r = isProject ? null : gaps.get(c.id) ?? a.rubric;
      const rub = r
        ? r.gaps.length
          ? div().min_w(0).truncate().text_size(px(size.small)).text_color(t.tones.signal.ink).child(`missing ${r.gaps.map((g) => GAPS[g] ?? g).join(", ")}`)
          : div().text_size(px(size.small)).text_color(t.tones.done.ink).child("rubric met")
        : div();
      return h_flex()
        .id(`row-${c.id}`)
        .gap(px(12))
        .pl(px(isProject ? 16 : 40))
        .pr(px(16))
        .h(px(isProject ? 44 : 36))
        .items_center()
        .border_b_1()
        .border_color(tok.hairline)
        .bg(isProject ? tok.base : tok.panel)
        .cursor_pointer()
        .hover((el) => el.bg(tok.raised))
        .on_click(open(c.id))
        .child(
          h_flex()
            .flex_1()
            .min_w(px(120))
            .gap(px(8))
            .items_center()
            .child(div().min_w(0).truncate().font_weight(isProject ? 600 : 500).child(c.title))
            .children(a.isNext ? [div().flex_none().px(px(6)).rounded(px(t.radius.chip)).bg(t.tones.accent.soft).text_color(t.tones.accent.ink).text_size(px(size.small)).child("next")] : []),
        )
        .child(div().w(px(110)).flex_none().truncate().text_size(px(size.small)).text_color(c.lead ? tok.textSoft : isProject ? t.tones.signal.ink : tok.muted).child(isProject ? (c.lead ? name(c.lead) : "no lead") : ""))
        .child(div().w(px(130)).flex_none().text_size(px(size.small)).text_color(tok.textSoft).child(c.start || c.due ? `${c.start ? day(c.start) + " – " : ""}${c.due ? day(c.due) : "no date"}` : "no dates"))
        .child(div().w(px(76)).flex_none().text_size(px(size.small)).text_color(a.daysLeft < 0 ? t.tones.failure.ink : tok.muted).child(left(a.daysLeft)))
        .child(health(a).w(px(230)).flex_none())
        .child(meter(a.progress).w(px(120)).flex_none())
        .child(rub.w(px(170)).flex_none());
    };

    const list = v_flex().id("projects-list").flex_1().min_w(0).overflow_y_scroll().pb(px(16));
    list.child(
      v_flex()
        .px(px(16))
        .pt(px(16))
        .pb(px(12))
        .gap(px(2))
        .child(div().text_size(px(size.heading)).font_weight(600).child("Projects"))
        .child(div().text_size(px(size.small)).text_color(tok.muted).child(`${projs.length} project${projs.length === 1 ? "" : "s"} · ${risky} at risk · ${day(progress.today)}`)),
    );
    if (projs.length === 0) list.child(note("No projects yet. A task of kind `project` with milestones under it shows here."));
    const initiatives = [...containers.filter((c) => c.kind === "initiative"), { id: null, title: "No initiative" }];
    for (const i of initiatives) {
      const mine = projs.filter((p) => (p.initiative ?? null) === i.id);
      if (mine.length === 0) continue;
      list.child(
        h_flex()
          .id(`initiative-${i.id ?? "none"}`)
          .px(px(16))
          .pt(px(12))
          .pb(px(6))
          .gap(px(8))
          .text_size(px(size.small))
          .text_color(tok.muted)
          .cursor_pointer()
          .on_click(() => i.id && run("task.open", { project: project.id, id: i.id }))
          .child(div().font_weight(600).text_color(tok.textSoft).child(i.title))
          .child(div().font_family(mono).child(String(mine.length))),
      );
      const block = v_flex().mx(px(16)).rounded(px(t.radius.panel)).border_1().border_color(tok.hairline).overflow_hidden();
      for (const p of mine) {
        block.child(row(p, true));
        for (const m of containers.filter((c) => c.kind === "milestone" && c.project === p.id)) block.child(row(m, false));
      }
      list.child(block);
    }

    // --- The audit: every way the plan is weaker than it looks.
    const side = v_flex().id("audit-list").w(px(320)).flex_none().border_l_1().border_color(tok.hairline).overflow_y_scroll().px(px(12)).pb(px(16));
    side.child(
      h_flex()
        .pt(px(16))
        .pb(px(8))
        .gap(px(8))
        .child(div().font_weight(600).child("Warnings"))
        .child(div().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(String(audit.warnings.length))),
    );
    if (audit.warnings.length === 0) side.child(div().text_size(px(size.small)).text_color(tok.muted).child("Nothing weakens the plan right now."));
    for (const [i, w] of audit.warnings.entries()) {
      const tn = w.severity === "risk" ? t.tones.failure : t.tones.signal;
      side.child(
        v_flex()
          .id(`warning-${i}`)
          .gap(px(2))
          .p(px(8))
          .mb(px(6))
          .rounded(px(t.radius.control))
          .border_1()
          .border_color(tok.hairline)
          .cursor_pointer()
          .hover((el) => el.bg(tok.raised))
          .on_click(open(w.subject))
          .child(
            h_flex()
              .gap(px(6))
              .items_center()
              .text_size(px(size.small))
              .child(div().flex_none().size(px(6)).rounded(px(3)).bg(tn.tone))
              .child(div().text_color(tn.ink).child(WARNINGS[w.kind] ?? w.kind))
              .child(div().text_color(tok.muted).child(w.severity)),
          )
          .child(div().font_weight(500).truncate().child(w.title))
          .child(div().text_size(px(size.small)).text_color(tok.textSoft).child(w.detail)),
      );
    }
    return root.child(h_flex().flex_1().min_h(0).items_start().child(list.h_full()).child(side.h_full()));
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
