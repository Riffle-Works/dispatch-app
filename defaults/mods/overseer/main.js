// The Overseer: talk to it, and answer what needs you. Type what you want in
// the box and press Enter; the Overseer plans it, makes the tasks and sends
// agents. When something waits on you (an agent's tool approval, a question,
// a run ready to merge or one that failed, a teammate leaving) it flags you
// down: a flag line in the conversation, and an item under "Needs you" with
// a button for each answer, which answers it at once.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { overseer, sessions, core, theme, px, run, call, Mark } from "dispatch";

// What each kind of waiting item is called, and its tone.
const KINDS = {
  gate: ["Approval", "warning"],
  question: ["Question", "warning"],
  review: ["Ready to merge", "success"],
  failed: ["Failed", "danger"],
  departure: ["Teammate leaving", "info"],
};

// How each speaker's lines are labelled.
const SPEAKERS = { user: "You", assistant: "Overseer", report: "Flag", notice: "Notice" };

export default class Overseer extends View {
  init(_props, cx) {
    this.cx = cx;
    this.replyTo = null; // a question being answered from the box
    this.history = false; // the whole conversation, scrolled, instead of its end
    this.error = null;
    this.box = InputState.new({ placeholder: "Tell the Overseer what you want, and press Enter" });
    this.box.on("submit", (_, cx) => this.send(cx));
  }

  // Sends what the box holds: an answer to the question being replied to, or
  // a line to the Overseer (opening a conversation when none is open).
  send(cx) {
    const text = this.box.value().trim();
    if (!text) return;
    this.box.set_value("");
    const reply = this.replyTo;
    this.replyTo = null;
    if (reply) {
      run("overseer.answer", { item: reply.item, choice: "reply", body: text });
      cx.notify();
      return;
    }
    this.cx.spawn(async (cx) => {
      try {
        let c = overseer().conversation;
        if (!c || c.state === "ended") c = await call("overseer.open", {});
        await call("overseer.say", { text, conversation: c.id });
        this.error = null;
      } catch (e) {
        this.error = `Not sent: ${e}`;
        this.box.set_value(text);
      }
      cx.notify();
    });
    cx.notify();
  }

  answer(item, choice, cx) {
    if (choice === "reply") {
      this.replyTo = item;
      cx.notify();
      return;
    }
    run("overseer.answer", { item: item.item, choice });
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const o = overseer();
    const root = v_flex().size_full().min_h(0).bg(tok.surface).text_color(tok.text);
    if (core().state !== "connected") {
      return root.child(div().p(px(16)).text_color(tok.text3).child("The Overseer appears once a core is connected."));
    }
    const c = o.conversation;
    const items = [...o.items].sort((a, b) => a.atMs - b.atMs);
    const chip = (text, tone) =>
      div().flex_none().px(px(6)).py(px(1)).rounded(px(4)).text_size(px(11)).bg(t.tones[tone].soft).text_color(t.tones[tone].ink).child(text);

    // --- The header: who it is, what it is doing, who leads, what waits.
    const state = o.willing === false ? "off" : c ? c.state : "no conversation";
    const head = h_flex().flex_none().gap(px(8)).px(px(14)).py(px(10)).items_center().border_b_1().border_color(tok.border);
    head.child(div().text_size(px(15)).child("Overseer"));
    head.child(chip(state, state === "thinking" ? "info" : state === "off" ? "danger" : "muted"));
    if (c && c.spentUsd > 0) head.child(div().text_size(px(11)).text_color(tok.text3).child(`$${c.spentUsd.toFixed(2)}`));
    head.child(div().flex_1());
    for (const l of leads(o)) head.child(div().text_size(px(11)).text_color(tok.text2).truncate().child(l));
    head.child(chip(`${items.length} need${items.length === 1 ? "s" : ""} you`, items.length ? "warning" : "muted"));
    root.child(head);

    if (o.willing === false) {
      root.child(
        h_flex()
          .flex_none()
          .gap(px(8))
          .px(px(14))
          .py(px(8))
          .items_center()
          .bg(t.tones.danger.soft)
          .child(div().flex_1().text_color(t.tones.danger.ink).child("The Overseer is off: it neither thinks nor wakes for what needs you."))
          .child(this.button("overseer-on", "Turn it on", true, () => run("overseer.willing", { willing: true }))),
      );
    }

    // --- Needs you: each item with its answers as buttons.
    if (items.length) {
      const list = v_flex().id("needs-you").flex_none().max_h(px(260)).overflow_y_scroll().gap(px(6)).px(px(14)).py(px(10)).bg(tok.sunken).border_b_1().border_color(tok.border);
      list.child(div().text_size(px(12)).text_color(t.tones.warning.ink).child(`Needs you · ${items.length}`));
      for (const it of items) {
        const [word, tone] = KINDS[it.kind] ?? [it.kind, "muted"];
        const label = it.gateType === "tool-approval" ? "Tool approval" : word;
        const buttons = h_flex().gap(px(6)).flex_wrap();
        it.choices.forEach((choice, i) =>
          buttons.child(this.button(`answer-${it.item}-${choice}`, choice, i === 0, (_, cx) => this.answer(it, choice, cx))),
        );
        list.child(
          v_flex()
            .id(`item-${it.item}`)
            .gap(px(6))
            .p(px(8))
            .rounded(px(6))
            .bg(tok.surface)
            .border_1()
            .border_color(t.tones[tone].line)
            .child(h_flex().gap(px(8)).items_center().child(chip(label, tone)).child(div().text_size(px(11)).text_color(tok.text3).truncate().child(it.task ?? it.item)))
            .child(div().text_size(px(13)).child(it.todo))
            .child(buttons),
        );
      }
      root.child(list);
    }

    // --- The conversation: its end, or all of it scrolled.
    const lines = o.lines;
    const convo = v_flex().id("conversation").flex_1().min_h(0).gap(px(8)).px(px(14)).py(px(10));
    if (this.history) convo.overflow_y_scroll();
    else convo.justify_end().overflow_hidden();
    if (!c) {
      convo.child(div().text_color(tok.text3).child("Say what you want built, for example: add offline mode. The Overseer plans it, makes the tasks and sends agents, and flags you down when something needs you."));
    }
    for (const l of lines) convo.child(this.line(l, t));
    if (c && c.state === "thinking") convo.child(div().flex_none().text_size(px(12)).text_color(t.tones.info.ink).child("The Overseer is thinking…"));
    root.child(convo);

    // --- The box.
    const foot = v_flex().flex_none().gap(px(6)).px(px(14)).py(px(10)).border_t_1().border_color(tok.border);
    const bar = h_flex().gap(px(8)).items_center().text_size(px(11)).text_color(tok.text3);
    if (this.replyTo) {
      bar.child(div().text_color(t.tones.warning.ink).truncate().child(`Replying to: ${this.replyTo.todo}`));
      bar.child(this.button("reply-cancel", "cancel", false, (_, cx) => {
        this.replyTo = null;
        cx.notify();
      }));
    } else {
      bar.child(div().child("Enter sends to the Overseer."));
    }
    bar.child(div().flex_1());
    if (lines.length) {
      bar.child(this.button("history", this.history ? "Latest" : "Earlier lines", false, (_, cx) => {
        this.history = !this.history;
        cx.notify();
      }));
    }
    foot.child(bar);
    foot.child(
      div()
        .id("overseer-box")
        .relative()
        .px(px(8))
        .py(px(6))
        .rounded(px(6))
        .border_1()
        .border_color(tok.controlBorder)
        .bg(tok.bg)
        .child(Input.new(this.box))
        .child(Mark.new("overseer-box")),
    );
    if (this.error) foot.child(div().text_size(px(11)).text_color(t.tones.danger.ink).child(this.error));
    root.child(foot);
    return root;
  }

  // One line of the conversation, styled by who said it.
  line(l, t) {
    const tok = t.tokens;
    const who = div().text_size(px(11)).text_color(tok.text3).child(SPEAKERS[l.role] ?? l.role);
    const body = div().text_size(px(13)).child(l.text);
    const box = v_flex().id(`line-${l.n}`).flex_none().gap(px(2)).px(px(10)).py(px(6)).rounded(px(6)).max_w(px(640));
    switch (l.role) {
      case "user":
        return h_flex().flex_none().justify_end().child(box.bg(t.tones.accent.soft).child(who).child(body));
      case "report":
        return box
          .bg(t.tones.warning.soft)
          .border_l_2()
          .border_color(t.tones.warning.tone)
          .child(who.text_color(t.tones.warning.ink))
          .child(body);
      case "tool":
        return box.child(div().text_size(px(11)).text_color(tok.text3).truncate().child(`Tool: ${l.text}`));
      case "notice":
      case "system":
        return box.child(div().text_size(px(12)).text_color(tok.text3).child(`${SPEAKERS[l.role] ?? "System"}: ${l.text}`));
      default:
        // What a tool answered the Overseer is for it, not the person: one line.
        if (/^[\w.]+ said: [{[]/.test(l.text)) {
          return box.child(div().text_size(px(11)).text_color(tok.text3).truncate().child(l.text));
        }
        return box.bg(tok.surface2).child(who).child(body);
    }
  }

  button(id, label, primary, onClick) {
    const t = theme();
    const tok = t.tokens;
    return div()
      .id(id)
      .relative()
      .px(px(10))
      .py(px(3))
      .rounded(px(4))
      .text_size(px(12))
      .cursor_pointer()
      .border_1()
      .border_color(primary ? tok.accent : tok.controlBorder)
      .bg(primary ? t.tones.accent.soft : tok.surface)
      .text_color(tok.text)
      .hover((el) => el.bg(tok.surface3))
      .on_click(onClick)
      .child(label)
      .child(Mark.new(id));
  }
}

// Who leads each shared project, in words: this core, or a teammate's.
function leads(o) {
  const out = [];
  for (const p of o.leads) {
    if (!p.lead) continue;
    const mine = p.lead.core === o.machine;
    const theirs = mine ? null : sessions().find((s) => s.remote && s.machine === p.lead.core);
    const who = mine ? "this core" : theirs ? `${theirs.device ?? theirs.machine}'s core` : "a teammate's core";
    out.push(`${p.name} led by ${who}`);
  }
  return out;
}
