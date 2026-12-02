// The terminal pane: one terminal the core holds, attached and typed into.
// It shows the terminal it was opened with (terminal.open, or a session's
// terminal through session.open), else the newest live one. Tabs along the
// top switch between live terminals.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { terminals, sessions, args, core, theme, px, run, Terminal } from "dispatch";
import { note, viewControls } from "./ui.js";

function title(t) {
  return t.name || (t.argv ?? []).join(" ") || t.id;
}

export default class TerminalPane extends View {
  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const all = terminals();
    const live = all.filter((x) => x.state === "live");
    const wanted = args("terminal").terminal;
    const shown = all.find((x) => x.id === wanted) ?? live[live.length - 1] ?? null;

    const pane = v_flex().size_full().bg(tok.panel).text_color(tok.text).text_size(px(size.body));

    // Tabs: one per live terminal, its status as a dot and a word.
    const tabs = h_flex().id("terminal-tabs").flex_none().h(px(40)).px(px(8)).gap(px(4)).items_center().border_b_1().border_color(tok.hairline).overflow_x_scroll();
    for (const x of live) {
      const on = shown && x.id === shown.id;
      const session = sessions().find((s) => s.terminal === x.id);
      const state = session?.state ?? x.status?.state ?? null;
      const tone = t.tones[t.status[state ?? "idle"] ?? "idle"];
      tabs.child(
        h_flex()
          .id(`tab-${x.id}`)
          .flex_none()
          .gap(px(8))
          .h(px(28))
          .px(px(12))
          .items_center()
          .rounded(px(t.radius.control))
          .cursor_pointer()
          .bg(on ? tok.raised : tok.panel)
          .text_color(on ? tok.text : tok.muted)
          .font_weight(on ? 500 : 400)
          .hover((el) => el.bg(tok.raised))
          .on_click(() => run("terminal.open", { terminal: x.id }))
          .child(div().size(px(8)).rounded(px(4)).bg(tone.tone))
          .child(title(x))
          .children(state ? [div().text_size(px(size.small)).text_color(tone.ink).child(state)] : []),
      );
    }
    tabs.child(div().flex_1()).child(viewControls("terminal-"));
    if (live.length > 0) pane.child(tabs);
    if (core().state !== "connected") return pane.child(note("Terminals appear once a core is connected."));
    if (!shown) return pane.child(note("No terminal is running. Open one from a session, or start one with terminal.run."));

    const head = h_flex()
      .flex_none()
      .h(px(28))
      .gap(px(12))
      .px(px(12))
      .items_center()
      .bg(tok.terminalBg)
      .text_size(px(size.small))
      .text_color(tok.muted)
      .child(div().flex_none().font_family(t.fonts.mono).text_color(tok.terminalFg).child(title(shown)))
      .child(div().min_w(0).truncate().font_family(t.fonts.mono).child(shown.cwd ?? ""))
      .child(div().flex_1())
      .child(
        div()
          .flex_none()
          .child(shown.state === "live" ? "Shift-page-up or the wheel scrolls back" : `Ended${shown.exitCode != null ? `, exit ${shown.exitCode}` : ""}`),
      );
    return pane.child(head).child(div().flex_1().min_h(0).bg(tok.terminalBg).px(px(8)).pb(px(4)).child(Terminal.new("pane", { terminal: shown.id })));
  }
}
