// The sidebar: the app and the project at the top (click the arrows to move
// to the next project), then a row per view, each with its count, the
// projects, and at the foot Settings, who you are and the theme.
//
// A row shows its view in the middle of the window (`panel.show`); the row
// of the view on screen is lit. Overseer is the default screen: the
// conversation between Coming in and Going out.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { projects, runs, overseer, core, app, theme, settings, px, run, call, Mark } from "dispatch";
import { icon, badge } from "./ui.js";

// Each row: its id, words, icon and the mod it shows.
const ROWS = [
  ["overseer", "Overseer", "overseer", "overseer"],
  ["issues", "Issues", "issues", "board"],
  ["needs", "Needs you", "inbox", "comingin"],
  ["week", "My week", "calendar", "week"],
  ["timeline", "Timeline", "timeline", "timeline"],
  ["graph", "Graph", "graph", "graph"],
  ["threads", "Threads", "threads", "threads"],
  ["landing", "Landing", "landing", "goingout"],
  ["docs", "Docs", "docs", "docs"],
  ["runs", "Runs", "runs", "sessions"],
];

// The views a row stands for, beyond its own mod: a task opened from Issues
// keeps Issues lit, a run from Runs keeps Runs lit.
const ALSO = { board: ["task", "allocation", "projects"], sessions: ["run", "terminal"] };

// How often the unread count is asked for, in milliseconds.
const UNREAD_EVERY = 5000;

export default class Sidebar extends View {
  init(_props, cx) {
    this.cx = cx;
    this.unread = 0;
    this.asked = 0;
  }

  // Asks the core how much mail waits for the person, at most every few seconds.
  askUnread() {
    if (Date.now() - this.asked < UNREAD_EVERY) return;
    this.asked = Date.now();
    this.cx.spawn(async (cx) => {
      try {
        const u = await call("message.unread", {});
        if (u.count !== this.unread) {
          this.unread = u.count;
          cx.notify();
        }
      } catch (_) {
        // No count is shown while the core cannot say.
      }
    });
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const connected = core().state === "connected";
    if (connected) this.askUnread();
    const all = connected ? projects() : [];
    const chosen = all.find((p) => p.id === localStorage.getItem("sidebar.project")) ?? all[0];
    const items = connected ? overseer().items.length : 0;
    const shown = app()?.shown ?? [];
    const current = shown.includes("overseer") ? "overseer" : ROWS.map((r) => r[3]).find((m) => shown.includes(m) || (ALSO[m] ?? []).some((x) => shown.includes(x)));
    const root = v_flex().size_full().bg(tok.base).text_color(tok.text).text_size(px(size.body));

    // --- The app and the project.
    const head = h_flex().flex_none().h(px(48)).px(px(14)).gap(px(10)).items_center();
    head.child(
      div()
        .flex_none()
        .size(px(22))
        .flex()
        .items_center()
        .justify_center()
        .rounded(px(6))
        .border_1()
        .border_color(tok.hairlineStrong)
        .bg(tok.base)
        .text_size(px(11))
        .font_weight(600)
        .child("D"),
    );
    head.child(
      v_flex()
        .flex_1()
        .min_w(0)
        .child(div().font_weight(600).line_height(1.2).child(settings().window?.title ?? "Dispatch"))
        .child(div().text_size(px(size.small)).text_color(tok.muted).truncate().line_height(1.2).child(chosen?.name ?? "No project")),
    );
    head.child(
      this.iconButton("next-project", "updown", () => {
        if (all.length < 2) return;
        const next = all[(all.indexOf(chosen) + 1) % all.length];
        localStorage.setItem("sidebar.project", next.id);
        run("panel.show", { mod: "board", args: { project: next.id } });
      }, t),
    );
    head.child(this.iconButton("hide-sidebar", "sidebar", () => run("layout.use", { name: "focus" }), t));
    root.child(head);

    // --- A row per view.
    const rs = connected ? runs({}) : [];
    const landing = rs.filter((r) => ["pr-open", "ready", "checks-failed"].includes(r.state)).length;
    const counts = { overseer: [items, "signal"], needs: [items, "signal"], threads: [this.unread, "accent"], landing: [landing, null] };
    const nav = v_flex().flex_none().px(px(8)).gap(px(0));
    for (const [id, label, glyph, mod] of ROWS) {
      const on = current === mod;
      const [n, tone] = counts[id] ?? [0, null];
      nav.child(
        h_flex()
          .id(`nav-${id}`)
          .relative()
          .h(px(30))
          .px(px(8))
          .gap(px(10))
          .items_center()
          .rounded(px(t.radius.control))
          .cursor_pointer()
          .bg(on ? tok.raisedHover : tok.base)
          .text_color(on ? tok.text : tok.textSoft)
          .hover((el) => el.bg(on ? tok.raisedHover : tok.raised))
          .on_click(() => run("panel.show", { mod, args: mod === "board" && chosen ? { project: chosen.id } : {} }))
          .child(icon(glyph, 16, on ? tok.accentInk : tok.muted))
          .child(div().flex_1().font_weight(on ? 500 : 450).child(label))
          .child(badge(n, tone))
          .child(Mark.new(`nav-${id}`)),
      );
    }
    root.child(nav);

    // --- The projects.
    root.child(
      h_flex()
        .flex_none()
        .mt(px(18))
        .px(px(16))
        .h(px(24))
        .items_center()
        .text_size(px(11))
        .text_color(tok.muted)
        .child(div().flex_1().font_weight(600).child("Projects"))
        .child(
          div()
            .id("projects-all")
            .relative()
            .cursor_pointer()
            .hover((el) => el.text_color(tok.text))
            .on_click(() => run("panel.show", { mod: "projects", args: chosen ? { project: chosen.id } : {} }))
            .child("All")
            .child(Mark.new("projects-all")),
        ),
    );
    const list = v_flex().id("sidebar-projects").flex_1().min_h(0).overflow_y_scroll().px(px(8));
    if (!all.length) list.child(div().px(px(8)).py(px(4)).text_size(px(size.small)).text_color(tok.muted).child("No projects yet"));
    for (const p of all) {
      list.child(
        h_flex()
          .id(`project-${p.id}`)
          .h(px(28))
          .px(px(8))
          .gap(px(10))
          .items_center()
          .rounded(px(t.radius.control))
          .cursor_pointer()
          .text_color(p === chosen ? tok.text : tok.textSoft)
          .hover((el) => el.bg(tok.raised))
          .on_click(() => {
            localStorage.setItem("sidebar.project", p.id);
            run("panel.show", { mod: "board", args: { project: p.id } });
          })
          .child(div().flex_none().size(px(8)).rounded(px(2)).bg(p === chosen ? tok.accent : tok.hairlineStrong))
          .child(div().flex_1().min_w(0).truncate().child(p.name)),
      );
    }
    root.child(list);

    // --- Settings, the person, the theme.
    const foot = v_flex().flex_none().border_t_1().border_color(tok.hairline).px(px(8)).py(px(8)).gap(px(2));
    const onSettings = current === undefined && shown.includes("settings");
    foot.child(
      h_flex()
        .id("nav-settings")
        .relative()
        .h(px(30))
        .px(px(8))
        .gap(px(10))
        .items_center()
        .rounded(px(t.radius.control))
        .cursor_pointer()
        .bg(onSettings ? tok.raisedHover : tok.base)
        .text_color(onSettings ? tok.text : tok.textSoft)
        .hover((el) => el.bg(tok.raised))
        .on_click(() => run("panel.show", { mod: "settings" }))
        .child(icon("settings", 16, tok.muted))
        .child(div().flex_1().child("Settings"))
        .child(Mark.new("nav-settings")),
    );
    const person = app()?.person || "You";
    const initials = person
      .split(/[^A-Za-z0-9]+/)
      .filter(Boolean)
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase();
    const dark = t.appearance !== "light";
    foot.child(
      h_flex()
        .h(px(34))
        .px(px(6))
        .gap(px(8))
        .items_center()
        .child(
          div()
            .flex_none()
            .size(px(22))
            .flex()
            .items_center()
            .justify_center()
            .rounded(px(11))
            .bg(t.tones.signal.soft)
            .text_color(t.tones.signal.ink)
            .text_size(px(9))
            .font_weight(600)
            .child(initials || "Y"),
        )
        .child(div().min_w(0).truncate().font_weight(500).child(person))
        .child(div().flex_none().px(px(6)).h(px(18)).flex().items_center().rounded(px(t.radius.chip)).border_1().border_color(tok.hairlineStrong).text_size(px(11)).text_color(tok.muted).child("Operator"))
        .child(div().flex_1())
        .child(this.iconButton("theme-toggle", dark ? "sun" : "moon", () => run("settings.set", { path: "theme", value: dark ? "light" : "dark" }), t)),
    );
    root.child(foot);
    return root;
  }

  // A small square button holding one icon.
  iconButton(id, glyph, onClick, t) {
    const tok = t.tokens;
    return div()
      .id(id)
      .relative()
      .flex_none()
      .size(px(24))
      .flex()
      .items_center()
      .justify_center()
      .rounded(px(t.radius.control))
      .cursor_pointer()
      .text_color(tok.muted)
      .hover((el) => el.bg(tok.raised).text_color(tok.text))
      .on_click(onClick)
      .child(icon(glyph, 15))
      .child(Mark.new(id));
  }
}
