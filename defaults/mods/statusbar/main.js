// The status bar: where the window stands with its core. With no core it
// says where the app looked and how to install one, with a button to copy
// the command and one to look again.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { core, theme, px, run } from "dispatch";

export default class StatusBar extends View {
  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const c = core();
    const button = (id, label, command, args) =>
      div()
        .id(id)
        .flex_none()
        .flex()
        .items_center()
        .h(px(20))
        .px(px(8))
        .rounded(px(t.radius.control))
        .border_1()
        .border_color(tok.hairlineStrong)
        .bg(tok.raised)
        .text_color(tok.text)
        .font_weight(500)
        .cursor_pointer()
        .hover((el) => el.bg(tok.raisedHover))
        .on_click(() => run(command, args))
        .child(label);

    const bar = h_flex().size_full().px(px(16)).gap(px(12)).items_center().bg(tok.base).text_size(px(t.text.small)).text_color(tok.muted);
    const state = (tone, word) =>
      h_flex()
        .flex_none()
        .gap(px(6))
        .items_center()
        .child(div().size(px(8)).rounded(px(4)).bg(t.tones[tone].tone))
        .child(div().text_color(t.tones[tone].ink).child(word));
    const mono = (text) => div().flex_none().font_family(t.fonts.mono).child(text);

    switch (c.state) {
      case "connected":
        return bar
          .child(state("done", "Connected"))
          .child(mono(`core ${c.version}`))
          .child(mono(`session ${c.session}`))
          .child(div().flex_1())
          .child(mono(`seq ${c.seq}`));
      case "missing":
        return bar
          .child(state("signal", "No core installed"))
          .child(div().flex_1().min_w(0).truncate().font_family(t.fonts.mono).text_color(tok.textSoft).child(c.install))
          .child(button("copy-install", "Copy install command", "clipboard.copy", { text: c.install }))
          .child(button("look-again", "Look again", "core.retry"));
      case "down":
        return bar
          .child(state("failure", "Core unreachable"))
          .child(div().flex_1().min_w(0).truncate().child(c.error))
          .child(button("look-again", "Look again", "core.retry"));
      case "starting":
        return bar.child(state("working", "Starting the core")).child(div().min_w(0).truncate().font_family(t.fonts.mono).child(c.bin));
      default:
        return bar.child(state("idle", "Looking for a core"));
    }
  }
}
