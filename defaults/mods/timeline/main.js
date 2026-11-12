// Timeline: a lane per open project, grouped by initiative, with a bar per
// milestone across a date axis and today's line (`planning.timeline`). Bars
// take their standing's tone and say it in words; banners name projects with
// no lead and milestones with no date. Click a bar or a lane to open it.
// `panel.show {mod: "timeline", args: {project, today}}` opens it on any.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { projects, core, args, recent, theme, settings, px, run, call } from "dispatch";

const VIEWS = [["week", "My week"], ["allocation", "Allocation"], ["projects", "Projects"], ["timeline", "Timeline"], ["graph", "Graph"]];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const HEALTH = { on_track: ["on track", "done"], at_risk: ["at risk", "signal"], overdue: ["overdue", "failure"], unscheduled: ["no date", "idle"], complete: ["complete", "done"], empty: ["no tasks", "idle"] };
const BLOCKS = { no_lead: "no lead", next_milestone_invalid: "next milestone incomplete" };
const DAY_MS = 86400000;
const DAY_W = 16; // points per day
const LANE_H = 44;
const LABEL_W = 240;

const ms = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
const day = (s) => (s ? `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}` : "");
const name = (p) => (p ?? "").replace(/^human:/, "");
const boardSeq = () => recent().filter((e) => /^(task|project|planning)\./.test(e.type ?? "")).reduce((m, e) => Math.max(m, e.seq ?? 0), 0);

export default class Timeline extends View {
  init(_props, cx) {
    this.cx = cx;
    this.project = localStorage.getItem("timeline.project");
  }

  applyArgs() {
    const a = args("timeline");
    const key = JSON.stringify(a);
    if (key === this.applied) return;
    this.applied = key;
    if (a.project) this.project = a.project;
    this.today = a.today ?? null;
  }

  // Reads the timeline again when the board changes.
  load(project) {
    const p = { project, ...(this.today ? { today: this.today } : {}) };
    const key = JSON.stringify([p, boardSeq()]);
    if (key === this.key || this.busy) return;
    this.key = key;
    this.busy = true;
    this.cx.spawn(async (cx) => {
      try {
        this.data = await call("planning.timeline", p);
        this.error = null;
      } catch (e) {
        this.error = `The timeline could not be read: ${e}`;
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
    if (core().state !== "connected") return root.child(note("The timeline appears once a core is connected."));
    const all = projects();
    if (all.length === 0) return root.child(note("No projects yet. Add one with `dispatch-core project add <folder>`."));
    const project = all.find((p) => p.id === this.project) ?? all[0];
    this.load(project.id);
    root.child(nav(t, "timeline", project, all, (p, cx) => {
      this.project = p;
      localStorage.setItem("timeline.project", p);
      cx.notify();
    }));
    const d = this.data;
    if (!d) return root.child(this.error ? note(this.error) : note("Reading the timeline…"));
    const open = (id) => () => run("task.open", { project: project.id, id });
    const start = ms(d.windowStart);
    const days = Math.round((ms(d.windowEnd) - start) / DAY_MS) + 1;
    const x = (s) => px(((ms(s) - start) / DAY_MS) * DAY_W);
    const width = px(days * DAY_W);
    const lanes = d.groups.flatMap((g) => g.lanes);
    const titles = new Map();
    for (const l of lanes) {
      titles.set(l.project, l.title);
      for (const b of [...l.bars, ...(l.undated ?? [])]) titles.set(b.milestone, b.title);
    }
    const bars = lanes.reduce((n, l) => n + l.bars.length + (l.undated ?? []).length, 0);

    // --- Title and banners for what the timeline cannot place or plan.
    const head = v_flex().px(px(16)).pt(px(16)).pb(px(8)).gap(px(8));
    head.child(
      h_flex()
        .gap(px(12))
        .items_end()
        .child(div().text_size(px(size.heading)).font_weight(600).child("Timeline"))
        .child(div().text_size(px(size.small)).text_color(tok.muted).child(`${lanes.length} project${lanes.length === 1 ? "" : "s"} · ${bars} milestone${bars === 1 ? "" : "s"} · ${day(d.windowStart)} – ${day(d.windowEnd)}`))
        .child(div().flex_1())
        .children(
          ["on_track", "at_risk", "overdue", "unscheduled"].map((s) =>
            h_flex()
              .gap(px(4))
              .items_center()
              .text_size(px(size.small))
              .text_color(tok.muted)
              .child(div().size(px(8)).rounded(px(2)).bg(t.tones[HEALTH[s][1]].tone))
              .child(HEALTH[s][0]),
          ),
        ),
    );
    const banners = h_flex().gap(px(8)).flex_wrap();
    const banner = (id, label, items) =>
      h_flex()
        .id(id)
        .gap(px(8))
        .max_w_full()
        .px(px(10))
        .py(px(4))
        .rounded(px(t.radius.control))
        .bg(t.tones.signal.soft)
        .border_1()
        .border_color(t.tones.signal.line)
        .text_size(px(size.small))
        .child(div().flex_none().font_weight(600).text_color(t.tones.signal.ink).child(label))
        .child(div().min_w(0).truncate().text_color(tok.textSoft).child(items));
    const b = d.banners ?? {};
    if (b.projectsWithoutLead?.length) banners.child(banner("banner-lead", "No lead", b.projectsWithoutLead.map((p) => titles.get(p) ?? p).join(", ")));
    if (b.milestonesWithoutDate?.length) banners.child(banner("banner-date", "No target date", b.milestonesWithoutDate.map((m) => titles.get(m) ?? m).join(", ")));
    const blocked = (b.blockedProjects ?? []).filter((p) => p.reason !== "no_lead");
    if (blocked.length) banners.child(banner("banner-blocked", "Allocation blocked", blocked.map((p) => `${titles.get(p.project) ?? p.project}: ${BLOCKS[p.reason] ?? p.reason}`).join(" · ")));
    if (b.unplanned) banners.child(banner("banner-unplanned", "In no milestone", `${b.unplanned} open task${b.unplanned === 1 ? "" : "s"}`));
    head.child(banners);
    root.child(head);
    if (lanes.length === 0) return root.child(note("No open projects. A task of kind `project` with dated milestones shows here."));

    // --- The axis: months above, each Monday's date below, weekends shaded.
    const labels = v_flex().w(px(LABEL_W)).flex_none().border_r_1().border_color(tok.hairline);
    const grid = v_flex().w(width).flex_none().relative();
    const months = div().relative().h(px(22)).w(width);
    const weeks = div().relative().h(px(22)).w(width).border_b_1().border_color(tok.hairline);
    const shade = div().absolute().top(0).left(0).w(width).h_full();
    for (let i = 0; i < days; i++) {
      const date = new Date(start + i * DAY_MS);
      const iso = date.toISOString().slice(0, 10);
      const left = px(i * DAY_W);
      if (date.getUTCDate() === 1 || (i === 0 && date.getUTCDate() < 24)) months.child(div().absolute().top(px(4)).left(left).pl(px(4)).text_size(px(size.small)).font_weight(600).text_color(tok.textSoft).child(`${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`));
      if (date.getUTCDay() === 1) {
        weeks.child(div().absolute().top(px(4)).left(left).pl(px(3)).text_size(px(size.small)).font_family(mono).text_color(iso === d.today ? tok.accentInk : tok.muted).child(String(date.getUTCDate())));
        shade.child(div().absolute().top(0).left(left).w(px(1)).h_full().bg(tok.hairline));
      }
      if (date.getUTCDay() === 0 || date.getUTCDay() === 6) shade.child(div().absolute().top(0).left(left).w(px(DAY_W)).h_full().bg(tok.base).opacity(0.3));
    }
    labels.child(div().h(px(22))).child(h_flex().h(px(22)).px(px(12)).items_center().border_b_1().border_color(tok.hairline).text_size(px(size.small)).text_color(tok.muted).child("Project"));

    // --- Lanes: initiatives as headings, a project per lane, a bar per milestone.
    const rows = v_flex().relative().w(width);
    rows.child(shade);
    for (const g of d.groups) {
      labels.child(h_flex().h(px(28)).px(px(12)).items_center().bg(tok.base).text_size(px(size.small)).font_weight(600).text_color(tok.textSoft).child(g.title ?? "No initiative"));
      rows.child(div().h(px(28)).w(width).bg(tok.base).opacity(0.6));
      for (const l of g.lanes) {
        labels.child(
          v_flex()
            .id(`lane-${l.project}`)
            .h(px(LANE_H))
            .px(px(12))
            .justify_center()
            .border_b_1()
            .border_color(tok.hairline)
            .cursor_pointer()
            .hover((el) => el.bg(tok.raised))
            .on_click(open(l.project))
            .child(div().truncate().font_weight(500).child(l.title))
            .child(div().truncate().text_size(px(size.small)).text_color(l.lead ? tok.muted : t.tones.signal.ink).child(`${l.lead ? name(l.lead) : "no lead"} · ${l.status}${l.active ? "" : " · inactive"}`)),
        );
        const lane = div().relative().h(px(LANE_H)).w(width).border_b_1().border_color(tok.hairline);
        if (l.start && l.end) lane.child(div().absolute().top(px(LANE_H - 5)).left(x(l.start)).w(px(Math.max(1, (ms(l.end) - ms(l.start)) / DAY_MS + 1) * DAY_W)).h(px(2)).bg(tok.hairlineStrong));
        const pill = (bar, left, w, dated) => {
          const [words, toneName] = HEALTH[bar.status] ?? [bar.status, "idle"];
          const tn = t.tones[toneName];
          const p = bar.progress ?? { completed: 0, scope: 0 };
          const el = h_flex()
            .id(`bar-${bar.milestone}`)
            .absolute()
            .top(px(8))
            .left(left)
            .w(w)
            .h(px(LANE_H - 16))
            .px(px(8))
            .gap(px(6))
            .items_center()
            .overflow_hidden()
            .rounded(px(t.radius.control))
            .bg(tn.soft)
            .border_1()
            .border_color(bar.isNext ? tn.tone : tn.line)
            .cursor_pointer()
            .hover((el) => el.border_color(tn.tone))
            .tooltip(`${bar.title}: ${words}${bar.end ? `, due ${day(bar.end)}` : ""}, ${p.completed}/${p.scope} done`)
            .on_click(open(bar.milestone))
            .child(div().flex_none().size(px(6)).rounded(px(3)).bg(tn.tone))
            .child(div().min_w(0).truncate().text_size(px(size.small)).font_weight(bar.isNext ? 600 : 500).text_color(tok.text).child(bar.title))
            .child(div().flex_none().text_size(px(size.small)).text_color(tn.ink).child(dated ? words : "no date"))
            .child(div().flex_none().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(`${p.completed}/${p.scope}`));
          return dated ? el : el.border_dashed();
        };
        // A bar covers its due day; one starting on another's due day starts the day after.
        const ends = new Set(l.bars.map((bar) => bar.end));
        for (const bar of l.bars) {
          const skip = ends.has(bar.start) ? 1 : 0;
          const n = Math.max(1, (ms(bar.end) - ms(bar.start)) / DAY_MS + 1 - skip);
          lane.child(pill(bar, x(bar.start) + px(skip * DAY_W), px(Math.max(n * DAY_W - 2, 132)), true));
        }
        for (const [i, bar] of (l.undated ?? []).entries()) lane.child(pill(bar, x(d.today) + px(8 + i * 196), px(188), false));
        rows.child(lane);
      }
    }
    // Today's line, over everything.
    const todayX = x(d.today);
    rows.child(div().absolute().top(0).left(todayX).w(px(2)).h_full().bg(tok.accent));
    weeks.child(div().absolute().top(0).left(todayX).w(px(2)).h_full().bg(tok.accent));
    months.child(div().absolute().top(px(4)).left(todayX + px(4)).text_size(px(size.small)).font_weight(600).text_color(tok.accentInk).child("Today"));
    grid.child(months).child(weeks).child(rows);
    const chart = h_flex().items_start().child(labels).child(div().id("timeline-axis").flex_1().min_w(0).overflow_x_scroll().child(grid));
    return root.child(div().id("timeline-chart").flex_1().min_h(0).mx(px(16)).mb(px(16)).rounded(px(t.radius.panel)).border_1().border_color(tok.hairline).overflow_y_scroll().child(chart));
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
