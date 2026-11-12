// The top bar: the Overseer's orb in the middle, lit with a count when
// something needs you, and the project under it; on the right, the ways to
// the other views (tasks, sessions, the terminal) and the work's state at a
// glance, each a dot and a number in its tone. Click the orb to come back to
// the Overseer; click the project to move to the next one.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { projects, runs, overseer, core, theme, settings, px, run, Mark } from "dispatch";

const LIVE = ["starting", "working", "checking", "reviewing", "fixing"];

export default class TopBar extends View {
  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const bar = h_flex().size_full().px(px(16)).items_center().bg(tok.base).text_color(tok.text).text_size(px(size.body));
    const c = core();

    // --- Left: only when the core is not there, what is happening.
    const left = h_flex().flex_1().min_w(0).gap(px(8)).items_center().text_size(px(size.small)).text_color(tok.muted);
    if (c.state !== "connected") {
      const [tone, word] = c.state === "down" ? ["failure", "The core cannot be reached"] : c.state === "missing" ? ["signal", "No Dispatch core is installed"] : ["idle", "Looking for the core"];
      left.child(div().flex_none().size(px(8)).rounded(px(4)).bg(t.tones[tone].tone)).child(div().truncate().child(word));
    }

    // --- Middle: the orb and the project.
    const items = c.state === "connected" ? overseer().items.length : 0;
    const all = c.state === "connected" ? projects() : [];
    const chosen = all.find((p) => p.id === localStorage.getItem("topbar.project")) ?? all[0];
    const orb = div()
      .id("orb")
      .relative()
      .size(px(30))
      .flex()
      .items_center()
      .justify_center()
      .rounded(px(15))
      .cursor_pointer()
      .bg(items ? t.tones.signal.soft : tok.base)
      .on_click(() => run("panel.show", { mod: "overseer" }))
      .child(
        div()
          .size(px(22))
          .flex()
          .items_center()
          .justify_center()
          .rounded(px(11))
          .bg(t.tones.signal.tone)
          .child(
            div()
              .size(px(18))
              .flex()
              .items_center()
              .justify_center()
              .rounded(px(9))
              .bg(tok.base)
              .child(div().size(px(12)).rounded(px(6)).bg(t.tones.signal.tone)),
          ),
      )
      .child(Mark.new("orb"));
    if (items) {
      orb.child(
        div()
          .absolute()
          .top(px(-2))
          .right(px(-6))
          .min_w(px(16))
          .h(px(16))
          .px(px(4))
          .flex()
          .items_center()
          .justify_center()
          .rounded(px(8))
          .bg(t.tones.signal.tone)
          .text_color(tok.base)
          .text_size(px(10))
          .font_weight(600)
          .child(String(items)),
      );
    }
    const middle = v_flex().flex_none().items_center().gap(px(2)).child(orb);
    if (chosen) {
      const initials = chosen.name
        .split(/[^A-Za-z0-9]+/)
        .filter(Boolean)
        .map((w) => w[0])
        .join("")
        .slice(0, 2)
        .toUpperCase();
      middle.child(
        h_flex()
          .id("project-picker")
          .gap(px(6))
          .items_center()
          .px(px(6))
          .h(px(24))
          .rounded(px(t.radius.control))
          .cursor_pointer()
          .hover((el) => el.bg(tok.raised))
          .on_click((_, cx) => {
            const i = all.indexOf(chosen);
            localStorage.setItem("topbar.project", all[(i + 1) % all.length].id);
            run("panel.show", { mod: "board", args: { project: all[(i + 1) % all.length].id } });
            cx.notify();
          })
          .child(
            div()
              .size(px(16))
              .flex()
              .items_center()
              .justify_center()
              .rounded(px(4))
              .bg(t.tones.working.tone)
              .text_color(tok.onAccent)
              .text_size(px(8))
              .font_weight(600)
              .child(initials || "P"),
          )
          .child(div().font_weight(500).child(chosen.name))
          .children(all.length > 1 ? [div().text_size(px(size.small)).text_color(tok.muted).child("⌄")] : []),
      );
    }

    // --- Right: the other views, and the work at a glance.
    const link = (id, label, onClick, extra) =>
      h_flex()
        .id(id)
        .gap(px(4))
        .items_center()
        .h(px(28))
        .px(px(8))
        .rounded(px(t.radius.control))
        .cursor_pointer()
        .hover((el) => el.bg(tok.raised))
        .relative()
        .on_click(onClick)
        .child(label)
        .children(extra ? [div().text_color(tok.muted).child(extra)] : [])
        .child(Mark.new(id));
    const count = (id, tone, mark, n, onClick) =>
      h_flex()
        .id(id)
        .gap(px(4))
        .items_center()
        .h(px(28))
        .px(px(4))
        .rounded(px(t.radius.control))
        .cursor_pointer()
        .hover((el) => el.bg(tok.raised))
        .on_click(onClick)
        .child(mark)
        .child(div().font_weight(500).text_color(n ? t.tones[tone].ink : tok.muted).child(String(n)));
    const dot = (tone, on) => div().size(px(8)).rounded(px(4)).bg(on ? t.tones[tone].tone : tok.hairlineStrong);
    const glyph = (tone, g, on) => div().text_size(px(size.small)).font_weight(600).text_color(on ? t.tones[tone].ink : tok.muted).child(g);
    const right = h_flex().flex_1().min_w(0).justify_end().gap(px(8)).items_center();
    if (c.state === "connected") {
      const rs = runs({});
      const n = (states) => rs.filter((r) => states.includes(r.state)).length;
      const ready = n(["ready", "pr-open"]);
      const failed = n(["failed"]);
      const live = n(LIVE);
      const board = () => run("panel.show", { mod: "board" });
      right.child(link("to-tasks", "tasks", board));
      right.child(link("to-week", "week", () => run("panel.show", { mod: "week" })));
      right.child(link("to-plan", "plan", () => run("panel.show", { mod: "projects" })));
      right.child(
        h_flex()
          .gap(px(4))
          .items_center()
          .child(count("count-needs", "signal", dot("signal", items), items, () => run("panel.show", { mod: "overseer" })))
          .child(count("count-ready", "done", glyph("done", "◇", ready), ready, board))
          .child(count("count-failed", "failure", glyph("failure", "×", failed), failed, board))
          .child(count("count-live", "working", dot("working", live), live, () => run("panel.show", { mod: "sessions" }))),
      );
      right.child(link("to-sessions", "sessions", () => run("panel.show", { mod: "sessions" })));
      right.child(link("to-terminal", "terminal", () => run("panel.show", { mod: "terminal" })));
    }
    const next = settings().theme === "light" ? "dark" : "light";
    right.child(link("to-theme", next, () => run("settings.set", { path: "theme", value: next })));

    return bar.child(left).child(middle).child(right);
  }
}
