// Threads: your mail, as conversations. On the left, what waits on you
// (questions and handoffs not answered yet), then threads that reached you
// through a channel, then direct ones, each newest first with its unread
// count; on the right the thread picked, whole, with a box to reply (and its
// choices, for a question). Read from `message.inbox`; a thread from
// `message.thread`; a reply is `message.reply`.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { list, core, args, theme, px, call, Mark } from "dispatch";
import { chip, icon, ago, sentence, viewControls, TeamMail, teamOf } from "./ui.js";
import { inbox, teammates, members } from "./source.js";

// How often the inbox is read again, in milliseconds.
const EVERY = 4000;

export default class Threads extends View {
  init(_props, cx) {
    this.cx = cx;
    this.inbox = null;
    this.at = 0;
    this.thread = null; // the thread id open
    this.messages = null;
    this.error = null;
    this.folded = new Set();
    this.mail = new TeamMail(cx, inbox); // what you sent teammates that failed
    this.box = InputState.new({ placeholder: "Reply" });
    this.box.on("submit", (_, cx) => this.reply(this.box.value(), null, cx));
  }

  // Reads the inbox again when it is older than a few seconds.
  refresh(force) {
    // Mail moved (the core said so through the feed): read it now.
    const moved = core().mail ?? 0;
    if (moved !== this.moved) {
      this.moved = moved;
      force = true;
    }
    if (!force && Date.now() - this.at < EVERY) return;
    this.at = Date.now();
    this.cx.spawn(async (cx) => {
      try {
        // Every thread, read ones too: replying or marking read keeps it here.
        const got = await inbox({ limit: 200, markRead: false, state: ["held", "notified", "read", "answered"] });
        this.inbox = got.items ?? [];
        this.me = got.recipient ?? this.me;
        if (this.thread) this.messages = (await call("message.thread", { message: this.thread })).messages ?? [];
        this.error = null;
      } catch (e) {
        this.error = `The inbox could not be read: ${e}`;
      }
      cx.notify();
    });
  }

  open(thread) {
    this.thread = thread;
    this.messages = null;
    this.refresh(true);
  }

  // Replies to the thread's latest message, with a choice when one is given.
  reply(text, choice, cx) {
    const body = String(text ?? "").trim();
    const last = this.messages?.[this.messages.length - 1];
    if (!last || (!body && !choice)) return;
    this.box.set_value("");
    this.cx.spawn(async (cx) => {
      try {
        await call("message.reply", choice ? { message: last.id, body: body || sentence(choice), choice } : { message: last.id, body });
        this.error = null;
      } catch (e) {
        this.error = `Not sent: ${e}`;
        this.box.set_value(body);
      }
      this.refresh(true);
      cx.notify();
    });
    cx.notify();
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const root = v_flex().size_full().bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    if (core().state !== "connected") return root;
    this.refresh(false);
    const a = args("threads");
    if (a.thread && a.thread !== this.asked) {
      this.asked = a.thread;
      this.open(a.thread);
    }

    // Threads from the inbox: their latest message and unread count.
    const byThread = new Map();
    for (const { delivery, message } of this.inbox ?? []) {
      const th = byThread.get(message.thread) ?? { id: message.thread, latest: message, unread: 0, via: delivery.via, waiting: false };
      if (message.createdAtMs >= th.latest.createdAtMs) th.latest = message;
      if (delivery.state === "notified" || delivery.state === "held") th.unread++;
      if ((message.kind === "question" || message.kind === "handoff") && delivery.state !== "answered") th.waiting = true;
      byThread.set(message.thread, th);
    }
    // What you sent teammates that their core refused: its own group, and
    // the reason under the message in its thread.
    const team = teamOf(this, members);
    const to = teammates()
      .map((x) => x.address)
      .concat((team.teams ?? []).flatMap((tm) => (tm.devices ?? []).filter((d) => !d.me).map((d) => `human:${d.id}`)));
    const lost = this.mail.failed(to);
    const failedWhy = new Map(lost.map((x) => [x.message.id, x.delivery.reason ?? "their core refused it"]));
    const all = [...byThread.values()].sort((x, y) => y.latest.createdAtMs - x.latest.createdAtMs);
    for (const x of lost) {
      if (!byThread.has(x.message.thread)) all.push({ id: x.message.thread, latest: x.message, unread: 0, via: "direct", waiting: false, lost: true });
    }
    const groups = [
      ["Not delivered", all.filter((x) => x.lost)],
      ["Needs you", all.filter((x) => x.waiting)],
      ["Channels", all.filter((x) => !x.waiting && x.via === "channel")],
      ["Direct", all.filter((x) => !x.waiting && !x.lost && x.via !== "channel")],
    ];

    root.child(
      h_flex()
        .flex_none()
        .h(px(46))
        .px(px(16))
        .gap(px(10))
        .items_center()
        .border_b_1()
        .border_color(tok.hairline)
        .child(div().font_weight(600).child("Threads"))
        .child(div().text_color(tok.muted).child(`${list("channels").length} channels`))
        .child(div().flex_1())
        .child(viewControls("threads-")),
    );

    // --- The threads, grouped.
    const side = v_flex().id("threads-list").w(px(320)).flex_none().h_full().overflow_y_scroll().border_r_1().border_color(tok.hairline).py(px(8));
    if (this.inbox && !all.length) side.child(quiet("No mail yet. Questions and handoffs from agents and teammates arrive here.", t));
    for (const [name, members] of groups) {
      if (!members.length) continue;
      const folded = this.folded.has(name);
      side.child(
        h_flex()
          .id(`group-${name}`)
          .h(px(30))
          .px(px(16))
          .gap(px(8))
          .items_center()
          .cursor_pointer()
          .text_color(tok.textSoft)
          .on_click((_, cx) => {
            if (folded) this.folded.delete(name);
            else this.folded.add(name);
            cx.notify();
          })
          .child(icon(folded ? "right" : "down", 12, tok.muted))
          .child(div().child(name))
          .child(div().text_color(tok.muted).child(String(members.length))),
      );
      if (folded) continue;
      for (const th of members) {
        side.child(
          h_flex()
            .id(`thread-${th.id}`)
            .relative()
            .mx(px(8))
            .h(px(36))
            .px(px(10))
            .gap(px(8))
            .items_center()
            .rounded(px(t.radius.control))
            .cursor_pointer()
            .bg(this.thread === th.id ? tok.raisedHover : tok.panel)
            .hover((el) => el.bg(tok.raised))
            .on_click(() => this.open(th.id))
            .children(th.latest.who ? [div().flex_none().text_color(tok.textSoft).child(sender(th.latest))] : [])
            .child(div().flex_1().min_w(0).truncate().font_weight(th.unread ? 500 : 400).child(th.latest.body))
            .children(th.unread ? [div().flex_none().px(px(5)).h(px(16)).flex().items_center().rounded(px(4)).bg(tok.accent).text_color(tok.onAccent).text_size(px(11)).child(String(th.unread))] : [])
            .child(div().flex_none().text_size(px(size.small)).text_color(tok.muted).child(ago(th.latest.createdAtMs)))
            .child(Mark.new(`thread-${th.id}`)),
        );
      }
    }

    // --- The thread open.
    const pane = v_flex().flex_1().min_w(0).h_full();
    const body = v_flex().id("thread-body").flex_1().min_h(0).overflow_y_scroll().px(px(24)).py(px(16)).gap(px(14));
    if (this.error) body.child(div().text_color(t.tones.failure.ink).child(this.error));
    if (!this.thread) {
      body.child(
        v_flex()
          .mt(px(80))
          .mx(px(40))
          .p(px(24))
          .gap(px(6))
          .items_center()
          .rounded(px(t.radius.panel))
          .border_1()
          .border_color(tok.hairline)
          .child(icon("inbox", 20, tok.muted))
          .child(div().font_weight(600).text_size(px(size.title)).child("Pick a thread"))
          .child(div().text_size(px(size.small)).text_color(tok.muted).child("Questions and handoffs waiting on you are at the top.")),
      );
    } else if (!this.messages) body.child(quiet("Reading…", t));
    else {
      for (const m of this.messages) {
        body.child(
          v_flex()
            .gap(px(4))
            .child(h_flex().gap(px(8)).text_size(px(size.small)).text_color(tok.muted).child(div().font_weight(500).text_color(tok.textSoft).child(m.from === this.me ? "You" : sender(m))).children(m.kind === "message" ? [] : [div().child(m.kind)]).child(div().flex_1()).child(div().child(ago(m.createdAtMs))))
            .child(div().line_height(1.55).child(m.body))
            .children(failedWhy.has(m.id) ? [div().text_size(px(size.small)).text_color(t.tones.failure.ink).child(`Not delivered: ${failedWhy.get(m.id)}`)] : [])
            .children(m.choice ? [div().text_size(px(size.small)).text_color(tok.accentInk).child(`Chose ${sentence(m.choice)}`)] : []),
        );
      }
      const last = this.messages[this.messages.length - 1];
      if (last?.choices?.length && !this.messages.some((x) => x.replyTo === last.id)) {
        body.child(h_flex().gap(px(6)).flex_wrap().children(last.choices.map((c) => chip(`choose-${c}`, sentence(c), (_, cx) => this.reply("", c, cx), { small: true }))));
      }
    }
    pane.child(body);
    if (this.thread) {
      pane.child(
        div()
          .flex_none()
          .p(px(12))
          .border_t_1()
          .border_color(tok.hairline)
          .child(div().relative().px(px(10)).py(px(6)).rounded(px(t.radius.control)).border_1().border_color(tok.hairlineStrong).child(Input.new(this.box)).child(Mark.new("thread-box"))),
      );
    }
    return root.child(h_flex().flex_1().min_h(0).child(side).child(pane));
  }
}

// Who sent a message: a teammate by their name (`who`, from the team's
// signed list), with "'s agent" when their agent wrote; else its address.
function sender(m) {
  if (!m.who) return m.from;
  return String(m.from).startsWith("agent:") ? `${m.who}'s agent` : m.who;
}

function quiet(text, t) {
  return div().px(px(16)).py(px(8)).text_size(px(t.text.small)).line_height(1.5).text_color(t.tokens.muted).child(text);
}
