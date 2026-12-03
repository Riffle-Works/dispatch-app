// The sidebar: the app and the project at the top (click it for the Projects
// menu, as in 0.56), then a row per view, each with its count, the projects,
// and at the foot Customize (the area for changing this app), Settings, who
// you are and the theme. When a newer Dispatch is out, a card above Settings
// offers it.
//
// A row shows its view in the middle of the window (`panel.show`); the row
// of the view on screen is lit. Overseer is the default screen: the
// conversation between Coming in and Going out.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Popup } from "gpui-base";
import { projects, runs, sessions, overseer, core, app, args, theme, settings, update, px, run, call, Mark } from "dispatch";
import { icon, badge, button } from "./ui.js";

// Each row: its id, words, icon and the mod it shows.
const ROWS = [
  ["overseer", "Overseer", "overseer", "overseer"],
  ["issues", "Issues", "issues", "board"],
  ["needs", "Needs you", "inbox", "comingin"],
  ["week", "My week", "calendar", "week"],
  ["timeline", "Timeline", "timeline", "timeline"],
  ["graph", "Graph", "graph", "graph"],
  ["threads", "Threads", "threads", "threads"],
  ["team", "Team", "team", "team"],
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
    this.picking = false; // the Projects menu is open
    this.closedAt = 0; // when a press outside last closed it
  }

  // Asks the core how much mail waits for the person, at most every few seconds.
  askUnread() {
    // Mail moved (the core said so through the feed): ask now.
    const moved = core().mail ?? 0;
    if (moved === this.moved && Date.now() - this.asked < UNREAD_EVERY) return;
    this.moved = moved;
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
    // The current project: the one the board was last shown for, else the
    // last one picked here, else the first.
    const onBoard = args("board")?.project;
    if (onBoard && onBoard !== localStorage.getItem("sidebar.project") && all.some((p) => p.id === onBoard)) localStorage.setItem("sidebar.project", onBoard);
    const chosen = all.find((p) => p.id === localStorage.getItem("sidebar.project")) ?? all[0];
    const items = connected ? overseer().items.length : 0;
    const shown = app()?.shown ?? [];
    const current = shown.includes("overseer") ? "overseer" : ROWS.map((r) => r[3]).find((m) => shown.includes(m) || (ALSO[m] ?? []).some((x) => shown.includes(x)));
    const root = v_flex().size_full().bg(tok.base).text_color(tok.text).text_size(px(size.body));

    // --- The app and the project: a press opens the Projects menu.
    const head = h_flex().flex_none().h(px(48)).px(px(8)).gap(px(4)).items_center();
    const trigger = h_flex()
      .id("project-picker")
      .relative()
      .w_full()
      .h(px(38))
      .px(px(6))
      .gap(px(10))
      .items_center()
      .rounded(px(t.radius.control))
      .cursor_pointer()
      .bg(this.picking ? tok.raised : tok.base)
      .hover((el) => el.bg(tok.raised))
      .child(tile("D", false, t))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .child(div().font_weight(600).line_height(1.2).child(settings().window?.title ?? "Dispatch"))
          .child(div().text_size(px(size.small)).text_color(tok.muted).truncate().line_height(1.2).child(chosen?.name ?? "No project")),
      )
      .child(icon("updown", 15, tok.muted))
      .child(Mark.new("project-picker"))
      .on_click((_e, cx) => {
        // The press that closed the menu from outside also lands here.
        if (Date.now() - this.closedAt < 250) return;
        this.picking = !this.picking;
        cx.notify();
      });
    head.child(
      div()
        .flex_1()
        .min_w(0)
        .child(
          this.picking ? Popup.new("project-menu", trigger).anchor("top_left").content(this.menu(all, chosen, t)) : Popup.new("project-menu", trigger),
        ),
    );
    head.child(this.iconButton("hide-sidebar", "sidebar", () => run("layout.use", { name: "focus" }), t));
    root.child(head);

    // --- A row per view.
    const rs = connected ? runs({}) : [];
    const landing = rs.filter((r) => ["pr-open", "ready", "checks-failed"].includes(r.state)).length;
    // Teammates' live sessions: what the Team view shows working.
    const team = connected ? sessions().filter((x) => x.remote === true && x.state !== "ended").length : 0;
    const counts = { overseer: [items, "signal"], needs: [items, "signal"], threads: [this.unread, "accent"], team: [team, null], landing: [landing, null] };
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

    // --- Customize (its own area: the window changes to it), Settings, the
    // person, the theme.
    const foot = v_flex().flex_none().border_t_1().border_color(tok.hairline).px(px(8)).py(px(8)).gap(px(2));
    foot.child(
      h_flex()
        .id("nav-customize")
        .relative()
        .h(px(30))
        .px(px(8))
        .gap(px(10))
        .items_center()
        .rounded(px(t.radius.control))
        .cursor_pointer()
        .text_color(tok.textSoft)
        .hover((el) => el.bg(tok.raised))
        .on_click(() => run("app.area", { area: "customize" }))
        .child(icon("sparkle", 16, tok.accentInk))
        .child(div().flex_1().child("Customize"))
        .child(Mark.new("nav-customize")),
    );
    const onSettings = current === undefined && shown.includes("settings");
    // A newer Dispatch: say what happens to running agents, then install it.
    // A failed look (say, offline) stays quiet; a failed install says why.
    const u = update();
    if (u.latest) {
      const failed = !!u.error && !u.busy;
      const words = failed ? `Dispatch ${u.latest.version} did not install` : `Dispatch ${u.latest.version} is ready`;
      const card = v_flex()
        .mb(px(6))
        .p(px(10))
        .gap(px(6))
        .rounded(px(t.radius.control))
        .border_1()
        .border_color(tok.hairlineStrong)
        .bg(tok.raised)
        .child(
          h_flex()
            .gap(px(8))
            .items_center()
            .child(icon(failed ? "warning" : "sparkle", 14, failed ? t.tones.failure.ink : tok.accent))
            .child(div().min_w(0).truncate().font_weight(600).text_color(tok.text).child(words)),
        )
        .child(div().text_size(px(t.text.small)).text_color(tok.muted).child(u.busy || u.error || "Running agents keep running: the core restarts under them."));
      if (!u.busy) {
        card.child(button("update-install", failed ? "Try again" : "Update and restart", () => run("update.install"), { small: true, primary: true }));
      }
      foot.child(card);
    }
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

  // The Projects menu: each project by name with its folder, the current one
  // checked, and Add project… to choose a folder for a new one.
  menu(all, chosen, t) {
    const tok = t.tokens;
    const size = t.text;
    const pick = (fn) => (_e, cx) => {
      this.picking = false;
      fn();
      cx.notify();
    };
    const menu = v_flex()
      .id("project-menu-list")
      .w(px(236))
      .mt(px(4))
      .p(px(4))
      .rounded(px(t.radius.panel))
      .border_1()
      .border_color(tok.hairlineStrong)
      .bg(tok.panel)
      .shadow_lg()
      .text_size(px(size.body))
      .text_color(tok.text)
      .on_mouse_down_out((_e, cx) => {
        this.picking = false;
        this.closedAt = Date.now();
        cx.notify();
      })
      .child(div().px(px(8)).pt(px(4)).pb(px(4)).text_size(px(11)).font_weight(600).text_color(tok.muted).child("Projects"));
    const byName = [...all].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || (a.id < b.id ? -1 : 1));
    for (const p of byName) {
      const on = p === chosen;
      menu.child(
        h_flex()
          .id(`pick-${p.id}`)
          .relative()
          .h(px(40))
          .px(px(6))
          .gap(px(10))
          .items_center()
          .rounded(px(t.radius.control))
          .cursor_pointer()
          .hover((el) => el.bg(tok.raisedHover))
          .on_click(
            pick(() => {
              localStorage.setItem("sidebar.project", p.id);
              run("panel.show", { mod: "board", args: { project: p.id } });
            }),
          )
          .child(tile(initials(p.name), on, t))
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .child(div().truncate().font_weight(on ? 500 : 450).line_height(1.2).child(p.name))
              .child(div().truncate().text_size(px(size.small)).text_color(tok.muted).line_height(1.2).child(shortPath(p.path))),
          )
          .child(on ? icon("check", 14, tok.accentInk) : div().flex_none().size(px(14)))
          .child(Mark.new(`pick-${p.id}`)),
      );
    }
    menu.child(div().h(px(1)).mx(px(4)).my(px(4)).bg(tok.hairline));
    menu.child(
      h_flex()
        .id("add-project")
        .relative()
        .h(px(32))
        .px(px(6))
        .gap(px(10))
        .items_center()
        .rounded(px(t.radius.control))
        .cursor_pointer()
        .text_color(tok.textSoft)
        .hover((el) => el.bg(tok.raisedHover).text_color(tok.text))
        .on_click(pick(() => run("app.addProject")))
        .child(div().flex_none().size(px(22)).flex().items_center().justify_center().child(icon("plus", 15)))
        .child(div().flex_1().child("Add project…"))
        .child(Mark.new("add-project")),
    );
    return menu;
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

// A project's square: its initials, lit when it is the current one.
function tile(letters, on, t) {
  const tok = t.tokens;
  return div()
    .flex_none()
    .size(px(22))
    .flex()
    .items_center()
    .justify_center()
    .rounded(px(6))
    .border_1()
    .border_color(on ? tok.accent : tok.hairlineStrong)
    .bg(on ? tok.accent : tok.base)
    .text_color(on ? tok.onAccent : tok.text)
    .text_size(px(10))
    .font_weight(600)
    .child(letters);
}

// Up to two letters for a name: "dispatch-core" is DC, "Storefront" is ST.
function initials(name) {
  const words = name.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
  return (words[0] ?? "?").slice(0, 2).toUpperCase();
}

// A folder with the home folder written as `~`.
function shortPath(path) {
  return path.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, "~");
}
