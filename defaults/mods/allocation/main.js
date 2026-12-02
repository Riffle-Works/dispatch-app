// Allocation: what applying the plan would do now (`planning.allocation`).
// Each active project's verdict and why one is blocked, the tasks its lead
// would get (from which status to which, the estimate, past capacity or
// not), each person's load against capacity, and "Allocate", which applies
// it (`planning.allocate`) after a confirm. The runs applied so far follow.
// `panel.show {mod: "allocation", args: {project, today}}` opens it on any.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { projects, core, args, recent, theme, settings, px, run, call, Mark } from "dispatch";

const VIEWS = [["week", "My week"], ["allocation", "Allocation"], ["projects", "Projects"], ["timeline", "Timeline"], ["graph", "Graph"]];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const GAPS = { no_target_date: "target date", no_done_means: "done means…", no_project_lead: "project lead", no_tasks: "tasks" };
// A project's verdict: its words and the theme's tone.
const OUTCOME = { allocate: ["Allocating", "accent"], blocked: ["Blocked", "signal"], nothing_to_do: ["Nothing to do", "idle"], no_open_milestone: ["No open milestone", "idle"], inactive: ["Inactive", "idle"] };

const day = (s) => (s ? `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}` : "");
const pts = (n) => `${Number.isInteger(n) ? n : n.toFixed(1)} pt${n === 1 ? "" : "s"}`;
const name = (p) => (p ?? "").replace(/^human:/, "");
// Why a project gets nothing, in words.
function why(p) {
  if (p.blockReason === "no_lead") return "Project has no lead, so nothing is assigned";
  if (p.blockReason === "next_milestone_invalid") return `Next milestone is missing: ${(p.gaps ?? []).map((g) => GAPS[g] ?? g).join(", ")}`;
  if (p.outcome === "nothing_to_do") return "Every task in the next milestone has someone";
  if (p.outcome === "no_open_milestone") return "No open milestone to work on";
  return p.blockReason ?? "";
}
const boardSeq = () => recent().filter((e) => /^(task|project|planning)\./.test(e.type ?? "")).reduce((m, e) => Math.max(m, e.seq ?? 0), 0);

export default class Allocation extends View {
  init(_props, cx) {
    this.cx = cx;
    this.project = localStorage.getItem("allocation.project");
    this.confirming = false;
  }

  applyArgs() {
    const a = args("allocation");
    const key = JSON.stringify(a);
    if (key === this.applied) return;
    this.applied = key;
    if (a.project) this.project = a.project;
    this.today = a.today ?? null;
  }

  // Reads the preview and the runs again when the board changes.
  load(project) {
    const day = this.today ? { today: this.today } : {};
    const key = JSON.stringify([project, day, boardSeq(), this.ran ?? 0]);
    if (key === this.key || this.busy) return;
    this.key = key;
    this.busy = true;
    this.cx.spawn(async (cx) => {
      try {
        const [plan, runs] = await Promise.all([call("planning.allocation", { project, ...day }), call("planning.runs", { project, limit: 10 })]);
        this.plan = plan;
        this.runs = runs.runs ?? runs;
        this.error = null;
      } catch (e) {
        this.error = `The allocation could not be read: ${e}`;
      }
      this.busy = false;
      cx.notify();
    });
  }

  // Applies the allocation, says what it did, and reads everything again.
  allocate(project, cx) {
    this.confirming = false;
    this.applying = true;
    cx.notify();
    this.cx.spawn(async (cx) => {
      try {
        const r = await call("planning.allocate", { project, ...(this.today ? { today: this.today } : {}) });
        run("toast", { title: `Allocated ${r.assigned} task${r.assigned === 1 ? "" : "s"}`, body: r.failed ? `${r.failed} could not be assigned.` : "Each lead has their next milestone's tasks." });
        this.error = null;
      } catch (e) {
        this.error = `The allocation was not applied: ${e}`;
      }
      this.applying = false;
      this.ran = (this.ran ?? 0) + 1;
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
    if (core().state !== "connected") return root.child(note("Allocation appears once a core is connected."));
    const all = projects();
    if (all.length === 0) return root.child(note("No projects yet. Add one with `dispatch-core project add <folder>`."));
    const project = all.find((p) => p.id === this.project) ?? all[0];
    this.load(project.id);
    root.child(nav(t, "allocation", project, all, (p, cx) => {
      this.project = p;
      localStorage.setItem("allocation.project", p);
      cx.notify();
    }));
    const plan = this.plan;
    if (!plan) return root.child(this.error ? note(this.error) : note("Reading the plan…"));
    const n = plan.totals.actions;
    const allocating = plan.projects.filter((p) => p.actions.length > 0).length;

    // --- Title and the Allocate button, which asks before it applies.
    const button = (id, label, primary, onClick) =>
      div()
        .id(id)
        .flex_none()
        .h(px(28))
        .px(px(12))
        .flex()
        .items_center()
        .rounded(px(t.radius.control))
        .text_size(px(size.small))
        .font_weight(500)
        .cursor_pointer()
        .border_1()
        .border_color(primary ? tok.accent : tok.hairlineStrong)
        .bg(primary ? tok.accent : tok.panel)
        .text_color(primary ? tok.onAccent : tok.text)
        .hover((el) => el.opacity(0.85))
        .on_click(onClick)
        .relative()
        .child(label)
        .child(Mark.new(id));
    const actions = h_flex().gap(px(8)).items_center();
    if (this.applying) actions.child(div().text_size(px(size.small)).text_color(tok.muted).child("Allocating…"));
    else if (this.confirming) {
      actions
        .child(div().text_size(px(size.small)).text_color(tok.textSoft).child(`Assign ${n} task${n === 1 ? "" : "s"} and comment why?`))
        .child(button("allocate-cancel", "Cancel", false, (_, cx) => {
          this.confirming = false;
          cx.notify();
        }))
        .child(button("allocate-confirm", "Confirm", true, (_, cx) => this.allocate(project.id, cx)));
    } else if (n > 0) {
      actions.child(button("allocate", `Allocate ${n}`, true, (_, cx) => {
        this.confirming = true;
        cx.notify();
      }));
    } else actions.child(div().text_size(px(size.small)).text_color(tok.muted).child("Nothing to allocate"));
    const body = v_flex().id("allocation-page").flex_1().min_h(0).overflow_y_scroll().px(px(16)).pb(px(24));
    body.child(
      h_flex()
        .pt(px(16))
        .pb(px(4))
        .gap(px(12))
        .items_start()
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(px(2))
            .child(div().text_size(px(size.heading)).font_weight(600).child("Allocation"))
            .child(div().text_size(px(size.small)).text_color(tok.muted).child(`${n} task${n === 1 ? "" : "s"} to assign in ${allocating} project${allocating === 1 ? "" : "s"} · ${plan.totals.blockedProjects} blocked · ${day(plan.today)}`)),
        )
        .child(actions),
    );
    if (this.error) body.child(div().py(px(6)).text_color(t.tones.failure.ink).child(this.error));
    body.child(
      div()
        .max_w(px(720))
        .py(px(6))
        .text_size(px(size.small))
        .text_color(tok.textSoft)
        .child("Each unassigned task in a project's next milestone goes to the project's lead and moves out of backlog, with a comment saying why. Projects missing a lead, a date or a \"Done means\" line are skipped until they have one."),
    );

    // --- The preview, project by project.
    body.child(heading(t, "Preview", "if applied now"));
    for (const p of plan.projects) {
      const [words, toneName] = OUTCOME[p.outcome] ?? [p.outcome, "idle"];
      const tn = t.tones[toneName];
      const head = h_flex()
        .id(`project-${p.project}`)
        .gap(px(8))
        .py(px(8))
        .items_center()
        .child(div().font_weight(600).child(p.title))
        .child(
          h_flex()
            .gap(px(6))
            .px(px(8))
            .h(px(22))
            .items_center()
            .rounded(px(t.radius.chip))
            .bg(tn.soft)
            .text_size(px(size.small))
            .text_color(tn.ink)
            .child(div().size(px(6)).rounded(px(3)).bg(tn.tone))
            .child(p.actions.length ? `${words} ${p.actions.length}` : words),
        );
      const reason = why(p);
      if (p.outcome !== "allocate" && reason) head.child(div().min_w(0).truncate().text_size(px(size.small)).text_color(p.outcome === "blocked" ? tn.ink : tok.muted).child(reason));
      if (p.skipped?.length) head.child(div().text_size(px(size.small)).text_color(tok.muted).child(`${p.skipped.length} skipped`));
      body.child(head);
      if (p.actions.length === 0) continue;
      const table = v_flex().rounded(px(t.radius.panel)).border_1().border_color(tok.hairline).overflow_hidden().mb(px(8));
      const cols = (a, b, c, d, e) =>
        h_flex()
          .gap(px(12))
          .px(px(12))
          .items_center()
          .child(a.flex_1().min_w(0))
          .child(b.w(px(140)).flex_none())
          .child(c.w(px(150)).flex_none())
          .child(d.w(px(56)).flex_none())
          .child(e.w(px(100)).flex_none());
      const th = (s) => div().text_size(px(size.small)).text_color(tok.muted).child(s);
      table.child(cols(th("Task"), th("Assign to"), th("Status"), th("Estimate"), th("Capacity")).h(px(32)).bg(tok.base).border_b_1().border_color(tok.hairline));
      for (const a of p.actions) {
        const from = t.tones[t.status[a.fromStatus] ?? "idle"];
        const to = t.tones[t.status[a.toStatus ?? a.fromStatus] ?? "idle"];
        table.child(
          cols(
            v_flex()
              .child(div().truncate().font_weight(500).child(a.title))
              .child(div().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(a.task)),
            div().truncate().child(name(a.assignee)),
            h_flex()
              .gap(px(6))
              .items_center()
              .text_size(px(size.small))
              .child(div().text_color(from.ink).child(a.fromStatus))
              .child(div().text_color(tok.muted).child("→"))
              .child(div().text_color(to.ink).child(a.toStatus ?? a.fromStatus)),
            div().font_family(mono).text_size(px(size.small)).text_color(tok.textSoft).child(a.estimate === null ? "–" : pts(a.estimate)),
            div().text_size(px(size.small)).text_color(a.overCapacity ? t.tones.failure.ink : tok.muted).child(a.overCapacity ? "▲ over capacity" : "within"),
          )
            .id(`action-${a.task}`)
            .h(px(44))
            .border_b_1()
            .border_color(tok.hairline)
            .cursor_pointer()
            .hover((el) => el.bg(tok.raised))
            .on_click(() => run("task.open", { project: project.id, id: a.task })),
        );
      }
      body.child(table);
    }

    // --- People: committed and planned points against capacity.
    body.child(heading(t, "People", "load if applied"));
    if (plan.people.length === 0) body.child(note("No one has work or capacity yet."));
    for (const p of plan.people) {
      const cap = p.capacity;
      const scale = Math.max(cap ?? 0, p.planned, 1);
      const share = (v) => `${Math.round((Math.min(v, scale) / scale) * 100)}%`;
      const track = div().relative().flex_1().h(px(8)).rounded(px(4)).bg(tok.hairline).overflow_hidden();
      track.child(div().absolute().top(0).left(0).h_full().w(share(p.planned)).bg(p.over ? t.tones.failure.soft : t.tones.accent.soft));
      track.child(div().absolute().top(0).left(0).h_full().w(share(p.points)).bg(p.over ? t.tones.failure.tone : t.tones.accent.tone));
      if (cap) track.child(div().absolute().top(0).left(share(cap)).h_full().w(px(2)).bg(tok.text));
      body.child(
        h_flex()
          .id(`person-${p.person}`)
          .gap(px(12))
          .py(px(6))
          .items_center()
          .child(div().w(px(140)).flex_none().truncate().child(name(p.person)))
          .child(track)
          .child(
            div()
              .w(px(300))
              .flex_none()
              .font_family(mono)
              .text_size(px(size.small))
              .text_color(p.over ? t.tones.failure.ink : tok.textSoft)
              .child(`${pts(p.points)} + ${pts(Math.max(0, p.planned - p.points))} planned / ${cap === null ? "no capacity" : pts(cap)}${p.over ? " · over" : ""}`),
          ),
      );
    }

    // --- Runs applied so far.
    const runs = this.runs ?? [];
    body.child(heading(t, "Runs", `${runs.length} run${runs.length === 1 ? "" : "s"}`));
    if (runs.length === 0) body.child(div().py(px(8)).text_size(px(size.small)).text_color(tok.muted).child("No runs yet. Allocate applies the preview and keeps a record here."));
    for (const r of runs) {
      const box = v_flex().id(`run-${r.id}`).py(px(8)).gap(px(4)).border_b_1().border_color(tok.hairline);
      box.child(
        h_flex()
          .gap(px(10))
          .text_size(px(size.small))
          .child(div().font_weight(600).text_color(tok.text).child(day(r.day)))
          .child(div().text_color(tok.muted).child(r.trigger))
          .child(div().text_color(t.tones.done.ink).child(`${r.assigned} assigned`))
          .children(r.failed ? [div().text_color(t.tones.failure.ink).child(`${r.failed} failed`)] : [])
          .child(div().flex_1())
          .child(div().text_color(tok.muted).child((r.projects ?? []).map((v) => `${v.title}: ${v.outcome.replace(/_/g, " ")}`).join(" · "))),
      );
      for (const i of r.items ?? []) {
        box.child(
          h_flex()
            .id(`run-${r.id}-${i.task}`)
            .gap(px(8))
            .pl(px(12))
            .text_size(px(size.small))
            .text_color(tok.textSoft)
            .cursor_pointer()
            .hover((el) => el.text_color(tok.text))
            .on_click(() => run("task.open", { project: project.id, id: i.task }))
            .child(div().font_family(mono).text_color(tok.muted).child(i.task))
            .child(div().min_w(0).truncate().child(i.title))
            .child(div().text_color(tok.muted).child(`→ ${name(i.assignee)}`))
            .children(i.outcome === "failed" ? [div().text_color(t.tones.failure.ink).child(i.note ?? "failed")] : []),
        );
      }
      body.child(box);
    }
    return root.child(body);
  }
}

// A section's heading with its note on the right.
function heading(t, title, aside) {
  return h_flex()
    .mt(px(20))
    .pb(px(6))
    .border_b_1()
    .border_color(t.tokens.hairline)
    .child(div().font_weight(600).child(title))
    .child(div().flex_1())
    .child(div().text_size(px(t.text.small)).text_color(t.tokens.muted).child(aside));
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
