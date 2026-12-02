// My week: one person's open tasks by milestone (`planning.week`), what is
// due this week first, with each milestone's date, standing and progress,
// and the week's planned points against their capacity. The person is the
// operator unless another is picked. Click a task to open its page.
// `panel.show {mod: "week", args: {project, person, today}}` opens it on any.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { projects, tasks, core, args, recent, theme, settings, px, run, call, Mark } from "dispatch";

const VIEWS = [["week", "My week"], ["allocation", "Allocation"], ["projects", "Projects"], ["timeline", "Timeline"], ["graph", "Graph"]];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PRIORITY_BARS = { urgent: 3, high: 3, medium: 2, low: 1, none: 0 };
// A milestone's standing as words and the theme's tone for it.
const HEALTH = { on_track: ["on track", "done"], at_risk: ["at risk", "signal"], overdue: ["overdue", "failure"], unscheduled: ["no date", "idle"], complete: ["complete", "done"], empty: ["no tasks", "idle"] };

// `2026-11-05` as `Nov 5`.
const day = (s) => (s ? `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}` : "");
// Days left in words.
function left(n) {
  if (n === null || n === undefined) return "";
  if (n < 0) return `${-n} day${n === -1 ? "" : "s"} overdue`;
  if (n === 0) return "due today";
  return `${n} day${n === 1 ? "" : "s"} left`;
}
const pts = (n) => `${Number.isInteger(n) ? n : n.toFixed(1)} pt${n === 1 ? "" : "s"}`;
// The last board change the core reported, so the view reads again after one.
const boardSeq = () => recent().filter((e) => /^(task|project|planning)\./.test(e.type ?? "")).reduce((m, e) => Math.max(m, e.seq ?? 0), 0);

export default class Week extends View {
  init(_props, cx) {
    this.cx = cx;
    this.project = localStorage.getItem("week.project");
    this.person = null; // the operator
  }

  // Applies what `panel.show` asked for, once per request.
  applyArgs() {
    const a = args("week");
    const key = JSON.stringify(a);
    if (key === this.applied) return;
    this.applied = key;
    if (a.project) this.project = a.project;
    if ("person" in a) this.person = a.person;
    this.today = a.today ?? null;
  }

  // Reads the week (and who could be shown) again when the question or the board changes.
  load(project) {
    const params = { project, ...(this.person ? { person: this.person } : {}), ...(this.today ? { today: this.today } : {}) };
    const key = JSON.stringify([params, boardSeq()]);
    if (key === this.key || this.busy) return;
    this.key = key;
    this.busy = true;
    this.cx.spawn(async (cx) => {
      try {
        const [week, alloc] = await Promise.all([call("planning.week", params), call("planning.allocation", { project, ...(this.today ? { today: this.today } : {}) })]);
        if (!this.person) this.me = week.person;
        this.week = week;
        this.people = (alloc.people ?? []).map((p) => p.person);
        this.error = null;
      } catch (e) {
        this.error = `The week could not be read: ${e}`;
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
    if (core().state !== "connected") return root.child(note("My week appears once a core is connected."));
    const all = projects();
    if (all.length === 0) return root.child(note("No projects yet. Add one with `dispatch-core project add <folder>`."));
    const project = all.find((p) => p.id === this.project) ?? all[0];
    this.load(project.id);
    root.child(nav(t, "week", project, all, (p, cx) => {
      this.project = p;
      localStorage.setItem("week.project", p);
      cx.notify();
    }));
    if (this.error) root.child(note(this.error));
    const w = this.week;
    if (!w) return root.child(note("Reading the week…"));
    const titles = new Map(tasks({ project: project.id }).map((x) => [x.id, x.fields.title ?? x.id]));
    const shown = this.person ?? w.person;
    const isMe = !this.person || this.person === this.me;
    const name = (p) => (p ?? "").replace(/^human:/, "");

    // --- Title, whose week, and the person picker.
    const picker = h_flex().gap(px(4)).items_center().flex_wrap();
    const people = [...new Set([this.me ?? w.person, ...(this.people ?? []), shown])].filter(Boolean);
    for (const p of people) {
      const on = p === shown;
      picker.child(
        div()
          .id(`person-${p}`)
          .px(px(10))
          .h(px(26))
          .flex()
          .items_center()
          .rounded(px(t.radius.control))
          .border_1()
          .border_color(on ? tok.hairlineStrong : tok.panel)
          .bg(on ? tok.raised : tok.panel)
          .text_size(px(size.small))
          .text_color(on ? tok.text : tok.muted)
          .cursor_pointer()
          .hover((el) => el.bg(tok.raised))
          .on_click((_, cx) => {
            this.person = p === this.me ? null : p;
            cx.notify();
          })
          .child(p === this.me ? `${name(p)} (you)` : name(p)),
      );
    }
    const tot = w.totals;
    root.child(
      h_flex()
        .px(px(16))
        .pt(px(16))
        .pb(px(8))
        .gap(px(12))
        .items_start()
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .gap(px(2))
            .child(div().text_size(px(size.heading)).font_weight(600).child(isMe ? "My week" : `${name(shown)}'s week`))
            .child(div().text_size(px(size.small)).text_color(tok.muted).child(`${day(w.today)} · ${tot.thisWeek} due this week · ${tot.overdue} overdue · ${tot.open} open`)),
        )
        .child(picker),
    );

    // --- The week at a glance, and this week's points against capacity.
    const stat = (id, label, value, ink) =>
      v_flex()
        .id(`stat-${id}`)
        .flex_1()
        .min_w(px(80))
        .gap(px(2))
        .px(px(12))
        .py(px(8))
        .border_r_1()
        .border_color(tok.hairline)
        .child(div().text_size(px(size.small)).text_color(tok.muted).child(label))
        .child(div().font_family(mono).text_size(px(size.title)).text_color(ink ?? tok.text).child(String(value)));
    const cap = w.capacity;
    const planned = tot.pointsThisWeek ?? 0;
    const over = cap !== null && cap !== undefined && planned > cap;
    const capCell = v_flex()
      .flex_1()
      .min_w(px(180))
      .gap(px(6))
      .px(px(12))
      .py(px(8))
      .child(
        h_flex()
          .gap(px(8))
          .text_size(px(size.small))
          .child(div().text_color(tok.muted).child("This week"))
          .child(div().flex_1())
          .child(div().font_family(mono).text_color(over ? t.tones.failure.ink : tok.textSoft).child(cap === null || cap === undefined ? `${pts(planned)}, no capacity set` : `${pts(planned)} of ${pts(cap)}${over ? " · over capacity" : ""}`)),
      )
      .child(bar(t, cap ? Math.min(1, planned / cap) : 0, over ? t.tones.failure.tone : t.tones.accent.tone, px(6)));
    root.child(
      h_flex()
        .mx(px(16))
        .my(px(8))
        .rounded(px(t.radius.panel))
        .border_1()
        .border_color(tok.hairline)
        .child(stat("open", "Open", tot.open))
        .child(stat("this-week", "Due this week", tot.thisWeek))
        .child(stat("overdue", "Overdue", tot.overdue, tot.overdue ? t.tones.failure.ink : null))
        .child(stat("new", "New to you", tot.new, tot.new ? t.tones.accent.ink : null))
        .child(capCell),
    );

    // --- Sections: this week first, then later.
    const list = v_flex().id("week-list").flex_1().min_h(0).overflow_y_scroll().pb(px(16));
    if (w.sections.length === 0) list.child(note(`Nothing open for ${isMe ? "you" : name(shown)}. Allocation gives each project's lead its next milestone's tasks.`));
    const groups = [["This week", w.sections.filter((s) => s.thisWeek)], ["Later", w.sections.filter((s) => !s.thisWeek)]];
    for (const [label, sections] of groups) {
      if (sections.length === 0) continue;
      list.child(
        h_flex()
          .px(px(16))
          .pt(px(16))
          .pb(px(6))
          .gap(px(8))
          .child(div().font_weight(600).child(label))
          .child(div().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(String(sections.reduce((n, s) => n + s.rows.length, 0)))),
      );
      for (const s of sections) list.child(section(t, s, titles, project.id));
    }
    return root.child(list);
  }
}

// One milestone's block: its head (standing, title, project, date, progress)
// and its rows (priority, id, title, new, estimate, status).
function section(t, s, titles, project) {
  const tok = t.tokens;
  const size = t.text;
  const mono = t.fonts.mono;
  const [words, toneName] = HEALTH[s.status] ?? [s.status ?? "", "idle"];
  const h = t.tones[toneName];
  const p = s.progress ?? { completed: 0, scope: 0 };
  const box = v_flex().mx(px(16)).mb(px(8)).rounded(px(t.radius.panel)).border_1().border_color(tok.hairline).overflow_hidden();
  box.child(
    h_flex()
      .id(`milestone-${s.milestone ?? "none"}`)
      .gap(px(10))
      .px(px(12))
      .h(px(40))
      .items_center()
      .bg(tok.base)
      .border_b_1()
      .border_color(tok.hairline)
      .cursor_pointer()
      .hover((el) => el.bg(tok.raised))
      .on_click(() => s.milestone && run("task.open", { project, id: s.milestone }))
      .child(div().flex_none().size(px(8)).rounded(px(4)).bg(h.tone))
      .child(div().min_w(0).truncate().font_weight(600).child(s.title ?? "No milestone"))
      .child(div().flex_none().text_size(px(size.small)).text_color(tok.muted).child(s.project ? titles.get(s.project) ?? s.project : ""))
      .child(div().flex_1())
      .child(div().flex_none().text_size(px(size.small)).text_color(tok.textSoft).child(s.due ? `Due ${day(s.due)}` : "No target date"))
      .child(div().flex_none().text_size(px(size.small)).text_color(s.daysLeft < 0 ? t.tones.failure.ink : tok.muted).child(left(s.daysLeft)))
      .children(s.due ? [div().flex_none().text_size(px(size.small)).text_color(h.ink).child(words)] : [])
      .child(div().flex_none().w(px(96)).child(bar(t, p.scope ? p.completed / p.scope : 0, t.tones.done.tone, px(4))))
      .child(div().flex_none().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(`${p.completed}/${p.scope}`)),
  );
  for (const r of s.rows) {
    const st = t.tones[t.status[r.status] ?? "idle"];
    box.child(
      h_flex()
        .id(`task-${r.id}`)
        .gap(px(12))
        .px(px(12))
        .h(px(36))
        .items_center()
        .border_b_1()
        .border_color(tok.hairline)
        .cursor_pointer()
        .hover((el) => el.bg(tok.raised))
        .on_click(() => run("task.open", { project, id: r.id }))
        .relative()
        .child(priority(t, r.priority))
        .child(div().w(px(72)).flex_none().truncate().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(r.id))
        .child(div().flex_1().min_w(px(80)).truncate().font_weight(500).child(r.title))
        .children(r.new ? [div().flex_none().px(px(6)).rounded(px(t.radius.chip)).bg(t.tones.accent.soft).text_color(t.tones.accent.ink).text_size(px(size.small)).child("new")] : [])
        .children(r.due ? [div().flex_none().text_size(px(size.small)).text_color(tok.muted).child(`due ${day(r.due)}`)] : [])
        .child(div().w(px(52)).flex_none().font_family(mono).text_size(px(size.small)).text_color(r.estimate === null ? tok.muted : tok.textSoft).child(r.estimate === null ? "–" : pts(r.estimate)))
        .child(
          h_flex()
            .w(px(96))
            .flex_none()
            .gap(px(6))
            .items_center()
            .child(div().flex_none().size(px(8)).rounded(px(4)).bg(st.tone))
            .child(div().min_w(0).truncate().text_size(px(size.small)).text_color(st.ink).child(r.status)),
        )
        .child(Mark.new(`week-task-${r.id}`)),
    );
  }
  return box;
}

// A thin bar filled to `share` (0 to 1).
function bar(t, share, fill, height) {
  return div()
    .w_full()
    .h(height)
    .rounded(height)
    .bg(t.tokens.hairlineStrong)
    .overflow_hidden()
    .child(div().h_full().w(`${Math.round(Math.max(0, Math.min(1, share)) * 100)}%`).bg(fill));
}

// Priority as three bars, as on the board.
function priority(t, p) {
  const n = PRIORITY_BARS[p] ?? 0;
  const out = h_flex().flex_none().w(px(16)).h(px(12)).gap(px(2)).items_end();
  for (let i = 0; i < 3; i++) {
    out.child(div().w(px(3)).h(px(4 + i * 4)).rounded(px(1)).bg(i < n ? (p === "urgent" ? t.tokens.text : t.tokens.muted) : t.tokens.hairlineStrong));
  }
  return out;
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
