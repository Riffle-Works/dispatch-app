// The sessions list: every session on this machine and what it is doing.
// Blocked ones come first, because a blocked agent is waiting on you.
// Click a session to open its terminal.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { sessions, terminals, core, theme, px, run } from "dispatch";

// The order groups are shown in, and which states each holds.
const GROUPS = [
  { title: "Needs you", states: ["blocked", "error", "stalled"] },
  { title: "Working", states: ["working"] },
  { title: "Waiting", states: ["idle", "done", null] },
  { title: "Ended", states: ["ended"] },
];

function groupOf(state) {
  const i = GROUPS.findIndex((g) => g.states.includes(state ?? null));
  return i === -1 ? 2 : i;
}

function name(s, names) {
  return s.label || s.status?.message || names[s.terminal] || s.client || s.id;
}

export default class Sessions extends View {
  init() {
    this.showEnded = false;
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const tone = (state) => t.tones[t.status[state ?? "idle"] ?? "muted"];
    const all = [...sessions()].sort(
      (a, b) => groupOf(a.state) - groupOf(b.state) || (b.startedAtMs ?? 0) - (a.startedAtMs ?? 0),
    );
    const c = core();
    const names = Object.fromEntries(terminals().map((x) => [x.id, x.name || (x.argv ?? []).join(" ")]));
    const live = all.filter((s) => s.state !== "ended").length;
    const blocked = all.filter((s) => s.state === "blocked").length;

    const header = v_flex()
      .flex_none()
      .px(px(12))
      .py(px(10))
      .border_b_1()
      .border_color(tok.border)
      .child(div().text_size(px(13)).text_color(tok.text).child("Sessions"))
      .child(
        div()
          .text_size(px(11))
          .text_color(tok.text3)
          .child(c.state !== "connected" ? "No core connected" : `${live} live · ${blocked} need you`),
      );

    const row = (s) => {
      const tn = tone(s.state);
      const waiting = s.state === "blocked" ? s.waitingOn || s.status?.kind || "you" : null;
      const meta = h_flex()
        .gap(px(6))
        .text_size(px(11))
        .child(div().text_color(tn.ink).child(s.state ?? "no status"));
      if (waiting) meta.child(div().text_color(tok.text2).truncate().child(`waiting on ${waiting}`));
      meta.child(div().text_color(tok.text3).truncate().child(s.client ?? s.kind));
      const text = v_flex()
        .flex_1()
        .min_w(0)
        .child(div().text_size(px(13)).text_color(tok.text).truncate().child(name(s, names)))
        .child(meta);
      if (s.status?.progress != null) {
        const pct = Math.max(0, Math.min(100, s.status.progress));
        text.child(
          div()
            .mt(px(4))
            .h(px(3))
            .w_full()
            .rounded(px(2))
            .bg(tok.surface3)
            .child(div().h_full().rounded(px(2)).bg(tn.tone).w(px(2.4 * pct))),
        );
      }
      return h_flex()
        .id(`session-${s.id}`)
        .gap(px(8))
        .px(px(12))
        .py(px(6))
        .items_start()
        .cursor_pointer()
        .hover((el) => el.bg(tok.surface2))
        .on_click(() => run("session.open", { id: s.id }))
        .child(div().flex_none().mt(px(5)).size(px(8)).rounded(px(4)).bg(tn.tone))
        .child(text);
    };

    const body = v_flex().id("sessions-list").flex_1().min_h(0).overflow_y_scroll().py(px(4));
    const note = (text) => div().px(px(12)).py(px(8)).text_color(tok.text3).text_size(px(12)).child(text);
    if (c.state !== "connected") {
      body.child(note("Sessions appear once a core is connected."));
    } else if (all.length === 0) {
      body.child(note("No sessions yet. Start an agent from a task, or run one in a terminal."));
    }
    GROUPS.forEach((g, i) => {
      const members = all.filter((s) => groupOf(s.state) === i);
      if (members.length === 0) return;
      const ended = g.title === "Ended";
      const head = h_flex()
        .id(`group-${i}`)
        .px(px(12))
        .pt(px(10))
        .pb(px(4))
        .gap(px(6))
        .text_size(px(11))
        .text_color(i === 0 ? t.tones.warning.ink : tok.text3)
        .child(g.title)
        .child(div().text_color(tok.text3).child(String(members.length)));
      if (ended) {
        head
          .cursor_pointer()
          .on_click((_, cx) => {
            this.showEnded = !this.showEnded;
            cx.notify();
          })
          .child(div().text_color(tok.accentInk).child(this.showEnded ? "hide" : "show"));
      }
      body.child(head);
      if (!ended || this.showEnded) body.children(members.map(row));
    });

    return v_flex().size_full().bg(tok.bgSide).text_color(tok.text).child(header).child(body);
  }
}
