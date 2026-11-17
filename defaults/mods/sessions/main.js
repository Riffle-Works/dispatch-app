// The sessions list: every session on this machine and what it is doing,
// then teammates' sessions in the projects you share. Blocked ones come
// first, because a blocked agent is waiting on you. Click a session to open
// its terminal; a teammate's runs on their machine, so clicking it opens the
// task it works on instead.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { sessions, terminals, tasks, runs, core, theme, px, run } from "dispatch";
import { note, viewControls } from "./ui.js";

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
    const size = t.text;
    const mono = t.fonts.mono;
    const tone = (state) => t.tones[t.status[state ?? "idle"] ?? "idle"];
    const all = [...sessions()].sort((a, b) => groupOf(a) - groupOf(b) || (b.startedAtMs ?? 0) - (a.startedAtMs ?? 0));
    const c = core();
    const names = Object.fromEntries(terminals().map((x) => [x.id, x.name || (x.argv ?? []).join(" ")]));
    const live = all.filter((s) => !theirs(s) && s.state !== "ended").length;
    const blocked = all.filter((s) => !theirs(s) && s.state === "blocked").length;
    const taskOf = (s) => (s.task ? tasks().find((x) => x.id === s.task) : null);

    const header = h_flex()
      .flex_none()
      .h(px(48))
      .px(px(16))
      .gap(px(12))
      .items_center()
      .border_b_1()
      .border_color(tok.hairline)
      .child(div().text_size(px(size.title)).font_weight(600).child("Sessions"))
      .child(div().flex_1());
    if (c.state === "connected") {
      if (blocked) {
        header.child(
          h_flex()
            .gap(px(6))
            .items_center()
            .child(div().size(px(8)).rounded(px(4)).bg(t.tones.signal.tone))
            .child(div().text_size(px(size.small)).text_color(t.tones.signal.ink).child(`${blocked} need${blocked === 1 ? "s" : ""} you`)),
        );
      }
      header.child(div().text_size(px(size.small)).text_color(tok.muted).child(`${live} live`));
    }
    header.child(viewControls("sessions-"));

    const row = (s) => {
      const tn = tone(s.state);
      const other = theirs(s);
      const task = other ? taskOf(s) : null;
      const waiting =
        s.state !== "blocked"
          ? null
          : other
            ? (s.who ?? "them")
            : /^m-/.test(s.waitingOn ?? "")
              ? s.status?.kind === "question"
                ? "your answer"
                : "your approval"
              : s.waitingOn || s.status?.kind || "you";
      const meta = h_flex().gap(px(8)).text_size(px(size.small)).text_color(tok.muted).min_w(0);
      meta.child(div().flex_none().text_color(tn.ink).child(s.state ?? "no status"));
      if (waiting) meta.child(div().min_w(0).truncate().child(`waiting on ${waiting}`));
      // A teammate's session goes by whose it is (their name on the team's
      // signed device list), else by the machine it runs on.
      if (other) meta.child(div().min_w(0).truncate().child(s.who ? `by ${s.who}` : `on ${s.machine}`));
      meta.child(div().flex_1());
      meta.child(div().flex_none().font_family(mono).child(s.client ?? s.kind ?? ""));
      // An agent run's session goes by its task's title, not the run's id.
      const ofRun = !other ? runs({}).find((r) => r.session === s.id) : null;
      const runTask = ofRun ? tasks().find((x) => x.id === ofRun.task) : null;
      const title = other && !s.label && task ? task.fields.title : runTask ? runTask.fields.title : name(s, names);
      // The agent's own word on what it is doing, under its task's title.
      const said = runTask && s.status?.message ? s.status.message : null;
      const text = v_flex()
        .flex_1()
        .min_w(0)
        .gap(px(2))
        .child(div().font_weight(500).truncate().child(title ?? s.id))
        .children(said ? [div().text_color(tok.textSoft).truncate().child(said)] : [])
        .child(meta);
      if (s.status?.progress != null) {
        const pct = Math.max(0, Math.min(100, s.status.progress));
        text.child(
          h_flex()
            .mt(px(4))
            .h(px(4))
            .w_full()
            .rounded(px(2))
            .bg(tok.raised)
            .child(div().h_full().rounded(px(2)).bg(tn.tone).w(`${pct}%`)),
        );
      }
      const line = h_flex()
        .id(other ? `teammate-${s.id}` : `session-${s.id}`)
        .gap(px(12))
        .px(px(16))
        .py(px(8))
        .items_start()
        .border_b_1()
        .border_color(tok.hairline)
        .child(
          other
            ? div().flex_none().mt(px(6)).size(px(8)).rounded(px(4)).border_1().border_color(tn.tone)
            : div().flex_none().mt(px(6)).size(px(8)).rounded(px(4)).bg(tn.tone),
        )
        .child(text);
      const open = !other ? () => run("session.open", { id: s.id }) : task ? () => run("task.open", { project: task.project, id: task.id }) : null;
      return open ? line.cursor_pointer().hover((el) => el.bg(tok.raised)).on_click(open) : line;
    };

    const body = v_flex().id("sessions-list").flex_1().min_h(0).overflow_y_scroll();
    if (c.state !== "connected") {
      body.child(note("Sessions appear once a core is connected."));
    } else if (all.length === 0) {
      body.child(note("No sessions yet. Tell the Overseer what you want, or start an agent from a task."));
    }
    GROUPS.forEach((g, i) => {
      const members = all.filter((s) => groupOf(s) === i);
      if (members.length === 0) return;
      const ended = g.title === "Ended";
      const head = h_flex()
        .id(`group-${i}`)
        .px(px(16))
        .pt(px(16))
        .pb(px(4))
        .gap(px(8))
        .items_center()
        .text_size(px(size.small))
        .border_b_1()
        .border_color(tok.hairline)
        .child(div().font_weight(600).text_color(i === 0 ? t.tones.signal.ink : tok.textSoft).child(g.title))
        .child(div().font_family(mono).text_color(tok.muted).child(String(members.length)));
      if (ended) {
        head
          .cursor_pointer()
          .on_click((_, cx) => {
            this.showEnded = !this.showEnded;
            cx.notify();
          })
          .child(div().flex_1())
          .child(div().text_color(tok.accentInk).child(this.showEnded ? "Hide" : "Show"));
      }
      body.child(head);
      if (!ended || this.showEnded) body.children(members.map(row));
    });

    return v_flex().size_full().bg(tok.panel).text_color(tok.text).text_size(px(size.body)).child(header).child(body);
  }
}
