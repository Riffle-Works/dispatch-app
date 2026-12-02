// The sessions list, as a mod: every live session with its status, newest
// line and cost. Blocked first, because a blocked agent is waiting on you.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { sessions, projects, status, run } from "dispatch";

const COLOR = { blocked: "#e5534b", working: "#d29922", done: "#57ab5a", idle: "#768390" };
const ORDER = { blocked: 0, done: 1, working: 2, idle: 3 };

const header = (text) => div().text_size(11).text_color("#768390").py(4).child(text);

export default class Sessions extends View {
  render(cx) {
    const st = status();
    const list = [...sessions()].sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || a.id.localeCompare(b.id));
    const blocked = list.filter((s) => s.status === "blocked").length;
    return v_flex()
      .size_full()
      .p(12)
      .gap(2)
      .bg("#1b1d22")
      .text_color("#d6d9df")
      .text_size(13)
      .child(header(st.coreError ? `CORE DOWN: ${st.coreError}` : `PROJECTS (dispatch-core, seq ${st.coreSeq ?? "…"})`))
      .children(projects().map((p) => div().child(`${p.name}  ${p.path}`)))
      .child(header(`SESSIONS (mod, ${list.length}, ${blocked} blocked, stub seq ${st.stubSeq ?? "…"})`))
      .children(
        list.map((s) =>
          h_flex()
            .id(`session-${s.id}`)
            .gap(8)
            .items_center()
            .cursor_pointer()
            .hover((el) => el.bg("#2d333b"))
            .on_click(() => run("session.open", { id: s.id }))
            .child(div().size(8).rounded(4).bg(COLOR[s.status] ?? "#768390"))
            .child(div().w(90).child(s.label))
            .child(div().w(60).text_color("#768390").child(s.agent))
            .child(div().w(70).child(s.status))
            .child(div().w(70).child(`$${s.costUsd.toFixed(3)}`))
            .child(div().flex_1().min_w(0).truncate().text_color("#9da7b3").child(s.lastLine)),
        ),
      );
  }
}
