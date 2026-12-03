// Settings, in order: how to change this app itself (it is files an agent
// can change), Linear (`linear.js`), pairing an iPhone (`phones.js`) and the
// projects, how the window looks
// (theme, zoom, motion), what the Overseer runs on (the agent and the model a
// new conversation opens with, and whether it is on), then layouts and keys.
// Theme, zoom and motion are `settings.set`; the agent and model are kept
// here, in localStorage, where the Overseer reads them.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { projects, overseer, core, app, theme, settings, px, run } from "dispatch";
import { chip, link, button, viewControls } from "./ui.js";
import { Linear } from "./linear.js";
import { Phones } from "./phones.js";

// The models a new Overseer conversation can open with, as the Overseer lists them.
const MODELS = ["Opus 5.5", "Sonnet 5.5", "Haiku 5.5", "Agent's default"];

// The layouts that ship, and what each is for.
const LAYOUTS = [
  ["default", "The sidebar, the Overseer between Coming in and Going out"],
  ["focus", "One view across the window, no sidebar"],
  ["wide", "The board and a task side by side, a terminal under them"],
  ["classic", "The sessions on the left, the board first"],
  ["planning", "The planning views over the whole window"],
];

// A few of the shipped keys, as `keys.json` binds them.
const KEYS = [
  ["g o", "the Overseer"],
  ["g t", "Issues"],
  ["g x", "a terminal"],
  ["g w", "My week"],
  ["cmd-,", "these settings"],
  ["cmd-escape", "the default layout, always"],
];

export default class Settings extends View {
  init(_props, cx) {
    this.linear = new Linear(cx);
    this.phones = new Phones(cx);
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const s = settings();
    const a = { home: "", layout: "default", ...app() };
    const root = v_flex().size_full().bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    root.child(
      h_flex()
        .flex_none()
        .h(px(46))
        .px(px(16))
        .items_center()
        .border_b_1()
        .border_color(tok.hairline)
        .child(div().flex_1().font_weight(600).child("Settings"))
        .child(viewControls("settings-")),
    );
    const page = v_flex().id("settings-page").flex_1().min_h(0).overflow_y_scroll().px(px(32)).py(px(20)).gap(px(28)).max_w(px(760));

    // A section: its title, then rows of a label, a line about it, and controls.
    const section = (title, rows) => v_flex().gap(px(2)).child(div().pb(px(6)).text_size(px(size.title)).font_weight(600).child(title)).children(rows);
    const row = (label, about, controls) =>
      h_flex()
        .py(px(10))
        .gap(px(16))
        .items_center()
        .border_t_1()
        .border_color(tok.hairline)
        .child(v_flex().flex_1().min_w(0).gap(px(2)).child(div().font_weight(500).child(label)).children(about ? [div().text_size(px(size.small)).text_color(tok.muted).line_height(1.45).child(about)] : []))
        .child(h_flex().flex_none().gap(px(6)).children(controls));
    const choice = (id, label, on, onClick) => chip(id, label, onClick, { small: true, primary: on });

    // --- Customize this app.
    const home = String(a.home).replace(/^\/(Users|home)\/[^/]+/, "~");
    page.child(
      section("Customize this app", [
        row(
          "It is files",
          `Every panel is a small JavaScript file in ${home}/mods, every theme a JSON file in ${home}/themes, and AGENTS.md there explains it all. Customize is where you change them: ask Claude or Codex, see what changed and undo it, pick the look. cmd-shift-c goes there from anywhere.`,
          [
            chip("customize-again", "Show the welcome", () => run("panel.show", { mod: "overseer", args: { welcome: true } }), { small: true }),
            button("settings-customize", "Open Customize", () => run("app.area", { area: "customize" }), { primary: true }),
          ],
        ),
        row(
          "The hub",
          "Panels, themes and layouts other people made, reviewed before they are listed. It is in Customize, under Get more.",
          [
            button("settings-hub", "Browse the hub", () => {
              run("app.area", { area: "customize" });
              run("panel.show", { mod: "hub" });
            }),
          ],
        ),
      ]),
    );
    // --- Linear, then the projects.
    const all = core().state === "connected" ? projects() : [];
    if (all.length || core().state === "connected") {
      this.linear.refresh(all);
      page.child(v_flex().id("settings-linear").child(section("Linear", this.linear.rows(all, row))));
    }
    if (core().state === "connected") {
      this.phones.refresh();
      page.child(v_flex().id("settings-phones").child(section("iPhone", this.phones.rows(row))));
    }
    page.child(
      section("Projects", [
        ...all.map((p) =>
          row(p.name, p.path, [
            link(`project-open-${p.id}`, "Issues", () => {
              localStorage.setItem("sidebar.project", p.id);
              run("panel.show", { mod: "board", args: { project: p.id } });
            }),
          ]),
        ),
        row("Add a project", "Choose a folder; it shows here and in the sidebar at once.", [button("settings-add-project", "Add project…", () => run("app.addProject"))]),
      ]),
    );

    // --- Appearance.
    const dark = t.appearance !== "light";
    page.child(
      section("Appearance", [
        row("Theme", `themes/${s.theme ?? "dark"}.json in the app folder holds your colour changes.`, [
          choice("theme-dark", "Dark", dark, () => run("settings.set", { path: "theme", value: "dark" })),
          choice("theme-light", "Light", !dark, () => run("settings.set", { path: "theme", value: "light" })),
        ]),
        row("Zoom", `${Math.round((s.zoom ?? 1) * 100)}%`, [
          choice("zoom-out", "Smaller", false, () => run("zoom.out")),
          choice("zoom-reset", "Reset", false, () => run("zoom.reset")),
          choice("zoom-in", "Bigger", false, () => run("zoom.in")),
        ]),
        row("Motion", "Keep still, or follow the system's Reduce motion.", [
          choice("motion-system", "System", s.motion?.reduce === "system", () => run("settings.set", { path: "motion.reduce", value: "system" })),
          choice("motion-still", "Still", s.motion?.reduce === true, () => run("settings.set", { path: "motion.reduce", value: true })),
        ]),
      ]),
    );

    // --- The Overseer.
    const agent = localStorage.getItem("overseer.agent") === "codex" ? "codex" : "claude";
    const model = Number(localStorage.getItem("overseer.model") ?? 0) % MODELS.length;
    const setLocal = (key, value) => (_, cx) => {
      localStorage.setItem(key, value);
      cx.notify();
    };
    const o = core().state === "connected" ? overseer() : null;
    page.child(
      section("The Overseer", [
        row("Agent", "The program the Overseer thinks with, and the one that changes this app.", [
          choice("agent-claude", "Claude", agent === "claude", setLocal("overseer.agent", "claude")),
          choice("agent-codex", "Codex", agent === "codex", setLocal("overseer.agent", "codex")),
        ]),
        row("Model", "For the next conversation; an open one keeps its own.", MODELS.map((m, i) => choice(`model-${i}`, m, model === i, setLocal("overseer.model", String(i))))),
        row(
          "On",
          o?.willing === false ? "It is off: it neither thinks nor wakes for what needs you." : "It plans, makes tasks, sends agents and flags you.",
          o ? [choice("overseer-willing", o.willing === false ? "Turn it on" : "Turn it off", false, () => run("overseer.willing", { willing: o.willing === false }))] : [],
        ),
      ]),
    );

    // --- Layouts and keys.
    page.child(
      section("Layouts and keys", [
        ...LAYOUTS.map(([name, about]) => row(name, about, [choice(`layout-${name}`, a.layout === name ? "In use" : "Use", a.layout === name, () => run("layout.use", { name }))])),
        row(
          "Keys",
          `${KEYS.map(([k, w]) => `${k}: ${w}`).join(" · ")}. Yours go in keys.json; dispatch-app commands lists what a key can run.`,
          [],
        ),
      ]),
    );

    return root.child(page);
  }
}
