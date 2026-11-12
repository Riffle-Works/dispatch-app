// The sessions list: every session on this machine and what it is doing,
// then teammates' sessions in the projects you share. Blocked ones come
// first, because a blocked agent is waiting on you. Click a session to open
// its terminal; a teammate's runs on their machine, so clicking it opens the
// task it works on instead.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { sessions, terminals, tasks, core, theme, px, run } from "dispatch";

// The order groups are shown in, and which states each holds. Teammates'
// live sessions have their own group: they wait on their person, not you.
const GROUPS = [
  { title: "Needs you", states: ["blocked", "error", "stalled"] },
  { title: "Working", states: ["working"] },
  { title: "Waiting", states: ["idle", "done", null] },
  { title: "Teammates", states: [] },
  { title: "Ended", states: ["ended"] },
];
const TEAMMATES = GROUPS.findIndex((g) => g.title === "Teammates");

// The app marks a teammate's session `remote`; what it carries never decides.
function theirs(s) {
  return s.remote === true;
}

function groupOf(s) {
  if (theirs(s) && s.state !== "ended") return TEAMMATES;
  const i = GROUPS.findIndex((g) => g.states.includes(s.state ?? null));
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
      (a, b) => groupOf(a) - groupOf(b) || (b.startedAtMs ?? 0) - (a.startedAtMs ?? 0),
    );
    const c = core();
    const names = Object.fromEntries(terminals().map((x) => [x.id, x.name || (x.argv ?? []).join(" ")]));
    const live = all.filter((s) => !theirs(s) && s.state !== "ended").length;
    const blocked = all.filter((s) => !theirs(s) && s.state === "blocked").length;
    const team = all.filter((s) => theirs(s) && s.state !== "ended").length;
    const taskOf = (s) => (s.task ? tasks().find((x) => x.id === s.task) : null);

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
          .child(
            c.state !== "connected"
              ? "No core connected"
              : `${live} live · ${blocked} need you${team ? ` · ${team} teammates'` : ""}`,
          ),
      );

    const row = (s) => {
      const tn = tone(s.state);
      const other = theirs(s);
      const task = other ? taskOf(s) : null;
      const waiting = s.state === "blocked" ? s.waitingOn || s.status?.kind || (other ? "them" : "you") : null;
      const meta = h_flex()
        .gap(px(6))
        .text_size(px(11))
        .child(div().flex_none().text_color(tn.ink).child(s.state ?? "no status"));
      if (waiting) meta.child(div().text_color(tok.text2).truncate().child(`waiting on ${waiting}`));
      if (other) meta.child(div().text_color(tok.text2).truncate().child(`on ${s.machine}`));
      meta.child(div().text_color(tok.text3).truncate().child(s.client ?? s.kind));
      const title = other && !s.label && task ? task.fields.title : name(s, names);
      const text = v_flex()
        .flex_1()
        .min_w(0)
        .child(div().text_size(px(13)).text_color(tok.text).truncate().child(title ?? s.id))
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
      const line = h_flex()
        .id(other ? `teammate-${s.id}` : `session-${s.id}`)
        .gap(px(8))
        .px(px(12))
        .py(px(6))
        .items_start()
        .child(
          other
            ? div().flex_none().mt(px(5)).size(px(8)).rounded(px(4)).border_1().border_color(tn.tone)
            : div().flex_none().mt(px(5)).size(px(8)).rounded(px(4)).bg(tn.tone),
        )
        .child(text);
      if (!other) {
        return line.cursor_pointer().hover((el) => el.bg(tok.surface2)).on_click(() => run("session.open", { id: s.id }));
      }
      if (task) {
        return line
          .cursor_pointer()
          .hover((el) => el.bg(tok.surface2))
          .on_click(() => run("task.open", { project: task.project, id: task.id }));
      }
      return line;
    };

    const body = v_flex().id("sessions-list").flex_1().min_h(0).overflow_y_scroll().py(px(4));
    const note = (text) => div().px(px(12)).py(px(8)).text_color(tok.text3).text_size(px(12)).child(text);
    if (c.state !== "connected") {
      body.child(note("Sessions appear once a core is connected."));
    } else if (all.length === 0) {
      body.child(note("No sessions yet. Start an agent from a task, or run one in a terminal."));
    }
    GROUPS.forEach((g, i) => {
      const members = all.filter((s) => groupOf(s) === i);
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
