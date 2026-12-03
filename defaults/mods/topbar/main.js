// The header over the middle of the window: where you are (the project, then
// the view), a line about setup when the core is not there, a way into
// Customize (the area for changing this app), and "Search or
// jump to…": type a view's name, a task's id or words from its title, and
// press Enter to open it. In a layout without the sidebar it offers the
// default layout, sidebar and all, back.

import { View, div, svg } from "gpui-kit";
import { h_flex, Input, InputState } from "gpui-base";
import { projects, tasks, core, app, theme, px, run, Mark } from "dispatch";

// An icon from the shipped set. The header imports nothing beside it, so a
// copy of its main.js alone loads.
function icon(name, size, color) {
  const el = svg(`icons/${name}.svg`).flex_none().size(px(size));
  return color ? el.text_color(color) : el;
}

// Each view's name in the breadcrumb, by the mod that draws it.
const NAMES = {
  overseer: "Overseer",
  board: "Issues",
  task: "Issue",
  comingin: "Needs you",
  week: "My week",
  timeline: "Timeline",
  graph: "Graph",
  allocation: "Allocation",
  projects: "Projects",
  threads: "Threads",
  team: "Team",
  goingout: "Landing",
  docs: "Docs",
  sessions: "Runs",
  run: "Run",
  terminal: "Terminal",
  settings: "Settings",
  hub: "Hub",
  customize: "Customize",
};

// Panels around the view rather than the view itself.
const CHROME = new Set(["sidebar", "topbar", "comingin", "goingout"]);

// A mod's name as words, for a view this file does not name: "my-prs" is "My prs".
function named(mod) {
  return NAMES[mod] ?? mod.replace(/[-_]+/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export default class TopBar extends View {
  init(_props, cx) {
    this.box = InputState.new({ placeholder: "Search or jump to…" });
    this.box.on("submit", (_, cx) => {
      this.jump(this.box.value());
      this.box.set_value("");
      cx.notify();
    });
  }

  // Opens what `text` names: a view by its name, else a task by its id or
  // the words of its title, else the docs searched for it.
  jump(text) {
    const q = String(text).trim().toLowerCase();
    if (!q) return;
    const view = Object.entries(NAMES).find(([, name]) => name.toLowerCase() === q || name.toLowerCase().startsWith(q));
    if (view) return run("panel.show", { mod: view[0] });
    const found = tasks({}).find((x) => x.id.toLowerCase() === q) ?? tasks({}).find((x) => String(x.fields?.title ?? "").toLowerCase().includes(q));
    if (found) return run("task.open", { project: found.project, id: found.id });
    run("panel.show", { mod: "docs", args: { query: text } });
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const c = core();
    const a = { shown: [], ...app() };
    const bar = h_flex().size_full().px(px(16)).gap(px(12)).items_center().bg(tok.panel).text_color(tok.text).text_size(px(size.small));

    if (!a.shown.includes("sidebar")) {
      bar.child(
        div()
          .id("show-sidebar")
          .relative()
          .size(px(24))
          .flex()
          .items_center()
          .justify_center()
          .rounded(px(t.radius.control))
          .cursor_pointer()
          .text_color(tok.muted)
          .hover((el) => el.bg(tok.raised).text_color(tok.text))
          .on_click(() => run("layout.use", { name: "default" }))
          .child(icon("sidebar", 15))
          .child(Mark.new("show-sidebar")),
      );
    }

    // --- Where you are.
    const all = c.state === "connected" ? projects() : [];
    const project = all.find((p) => p.id === localStorage.getItem("sidebar.project")) ?? all[0];
    const page = a.shown.includes("overseer") ? "overseer" : Object.keys(NAMES).find((m) => a.shown.includes(m) && m !== "comingin" && m !== "goingout") ?? a.shown.find((m) => !CHROME.has(m)) ?? a.shown.find((m) => NAMES[m]);
    const crumbs = h_flex().id("crumbs").pl(px(32)).gap(px(8)).items_center();
    if (project) crumbs.child(div().text_color(tok.muted).child(project.name)).child(div().text_color(tok.muted).child("/"));
    crumbs.child(div().font_weight(500).child(page ? named(page) : "Overseer"));
    bar.child(crumbs);

    // --- Setup: only when the core is not there, what is happening.
    if (c.state !== "connected") {
      const [tone, word] = c.state === "down" ? ["failure", "The core cannot be reached"] : c.state === "missing" ? ["signal", "No Dispatch core is installed"] : ["idle", "Looking for the core"];
      bar.child(
        h_flex()
          .min_w(0)
          .gap(px(8))
          .items_center()
          .child(icon("warning", 14, t.tones[tone].tone))
          .child(div().font_weight(500).text_color(t.tones[tone].ink).child("Setup"))
          .child(div().truncate().text_color(tok.textSoft).child(word))
          .child(
            div()
              .id("setup-retry")
              .cursor_pointer()
              .text_color(tok.accentInk)
              .on_click(() => run("core.retry"))
              .child("Look again"),
          ),
      );
    }
    bar.child(div().flex_1());

    // --- Customize: the area for changing this app, a window of its own.
    bar.child(
      div()
        .id("topbar-customize")
        .relative()
        .h(px(28))
        .px(px(8))
        .gap(px(6))
        .flex()
        .items_center()
        .rounded(px(t.radius.control))
        .cursor_pointer()
        .text_color(tok.textSoft)
        .hover((el) => el.bg(tok.raised).text_color(tok.text))
        .on_click(() => run("app.area", { area: "customize" }))
        .child(icon("sparkle", 14, tok.accentInk))
        .child("Customize")
        .child(Mark.new("topbar-customize")),
    );

    // --- Search or jump to.
    bar.child(
      h_flex()
        .id("search")
        .relative()
        .w(px(220))
        .h(px(28))
        .px(px(8))
        .gap(px(6))
        .items_center()
        .rounded(px(t.radius.control))
        .border_1()
        .border_color(tok.hairlineStrong)
        .bg(tok.panel)
        .child(icon("search", 13, tok.muted))
        .child(div().flex_1().min_w(0).child(Input.new(this.box)))
        .child(Mark.new("search")),
    );
    return bar;
  }
}
