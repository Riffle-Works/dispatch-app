// The status bar: where the window stands with its core. With no core it
// says where the app looked and how to install one, with a button to copy
// the command and one to look again.

import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { core, theme, settings, px, run } from "dispatch";

export default class StatusBar extends View {
  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const c = core();
    const button = (id, label, command, args) =>
      div()
        .id(id)
        .px(px(8))
        .py(px(2))
        .rounded(px(4))
        .border_1()
        .border_color(tok.controlBorder)
        .text_color(tok.text)
        .cursor_pointer()
        .hover((el) => el.bg(tok.surface3))
        .on_click(() => run(command, args))
        .child(label);

    const bar = h_flex().size_full().px(px(10)).gap(px(10)).items_center().bg(tok.bgSide).text_size(px(11)).text_color(tok.text2);
    const dot = (tone) => div().flex_none().size(px(7)).rounded(px(4)).bg(t.tones[tone].tone);

    switch (c.state) {
      case "connected":
        return bar
          .child(dot("success"))
          .child(`Core ${c.version} · session ${c.session}`)
          .child(div().text_color(tok.text3).child(`seq ${c.seq}`));
      case "missing":
        return bar
          .child(dot("warning"))
          .child(div().text_color(tok.text).child("No Dispatch core is installed."))
          .child(div().flex_1().min_w(0).truncate().font_family(settings().font?.mono ?? "Menlo").child(c.install))
          .child(button("copy-install", "Copy install command", "clipboard.copy", { text: c.install }))
          .child(button("look-again", "Look again", "core.retry"));
      case "down":
        return bar
          .child(dot("danger"))
          .child(div().flex_1().min_w(0).truncate().child(`The core cannot be reached: ${c.error}`))
          .child(button("look-again", "Look again", "core.retry"));
      case "starting":
        return bar.child(dot("info")).child(`Starting the core (${c.bin})…`);
      default:
        return bar.child(dot("muted")).child("Looking for a core…");
    }
  }
}
