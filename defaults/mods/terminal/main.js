// The terminal pane: one terminal the core holds, attached and typed into.
// It shows the terminal it was opened with (terminal.open, or a session's
// terminal through session.open), else the newest live one. Tabs along the
// top switch between live terminals.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { terminals, sessions, args, core, theme, px, run, Terminal } from "dispatch";

function title(t) {
  return t.name || (t.argv ?? []).join(" ") || t.id;
}

export default class TerminalPane extends View {
  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const all = terminals();
    const live = all.filter((x) => x.state === "live");
    const wanted = args("terminal").terminal;
    const shown = all.find((x) => x.id === wanted) ?? live[live.length - 1] ?? null;

    const tabs = h_flex().id("terminal-tabs").flex_none().gap(px(2)).px(px(6)).py(px(4)).border_b_1().border_color(tok.border).bg(tok.bgSide).overflow_x_scroll();
    for (const x of live) {
      const on = shown && x.id === shown.id;
      const session = sessions().find((s) => s.terminal === x.id);
      const state = session?.state ?? x.status?.state ?? null;
      tabs.child(
        h_flex()
          .id(`tab-${x.id}`)
          .gap(px(6))
          .px(px(8))
          .py(px(3))
          .rounded(px(4))
          .text_size(px(12))
          .cursor_pointer()
          .bg(on ? tok.surface3 : tok.bgSide)
          .text_color(on ? tok.text : tok.text2)
          .hover((el) => el.bg(tok.surface2))
          .on_click(() => run("terminal.open", { terminal: x.id }))
          .child(div().size(px(7)).rounded(px(4)).bg(t.tones[t.status[state ?? "idle"] ?? "muted"].tone))
          .child(title(x))
          .child(div().text_color(tok.text3).child(state ?? "")),
      );
    }

    const pane = v_flex().size_full().bg(tok.bg).text_color(tok.text);
    if (live.length > 0) pane.child(tabs);
    if (core().state !== "connected") {
      return pane.child(div().p(px(16)).text_color(tok.text3).child("Terminals appear once a core is connected."));
    }
    if (!shown) {
      return pane.child(
        div().p(px(16)).text_color(tok.text3).child("No terminal is running. Open one from a session, or start one with terminal.run."),
      );
    }
    const head = h_flex()
      .flex_none()
      .gap(px(8))
      .px(px(10))
      .py(px(4))
      .text_size(px(11))
      .text_color(tok.text3)
      .child(div().text_color(tok.text2).child(title(shown)))
      .child(shown.cwd ?? "")
      .child(div().flex_1())
      .child(shown.state === "live" ? "shift-page-up and the wheel scroll back" : `ended${shown.exitCode != null ? ` (exit ${shown.exitCode})` : ""}`);
    return pane.child(head).child(div().flex_1().min_h(0).child(Terminal.new("pane", { terminal: shown.id })));
  }
}
