// The Overseer: talk to it, and answer what needs you. Type what you want in
// the box and press Enter; the Overseer plans it, makes the tasks and sends
// agents. When something waits on you (an agent's tool approval, a question,
// a run ready to merge or one that failed, a teammate leaving) it flags you
// down: a flag in the log, and an item under "Needs you" with a button for
// each answer, which answers it at once.
//
// The conversation reads as a dispatch log: who spoke and when in a narrow
// mono gutter, the words beside it in one column. Everything is quiet except
// what needs you, which is the theme's signal colour.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { overseer, task, core, theme, px, run, call, Mark } from "dispatch";

// What each kind of waiting item is called.
const KINDS = {
  gate: "Approval",
  question: "Question",
  review: "Ready to merge",
  failed: "Run failed",
  departure: "Teammate leaving",
};

// How each speaker is named in the gutter.
const SPEAKERS = { user: "You", assistant: "Overseer", report: "Flag" };

// How long a new flag stays lit before it settles, in milliseconds.
const PULSE_MS = 900;

// The gutter's width and the longest line the log lets text run, in points.
const GUTTER = 84;
const MEASURE = 600;

export default class Overseer extends View {
  init(_props, cx) {
    this.cx = cx;
    this.replyTo = null; // a question being answered from the box
    this.history = false; // the whole conversation, scrolled, instead of its end
    this.error = null;
    this.focused = false;
    this.seen = null; // flags already shown, so only a new one pulses
    this.lit = new Set(); // flags pulsing now
    this.box = InputState.new({ placeholder: "Tell the Overseer what you want" });
    this.box.on("submit", (_, cx) => this.send(cx));
    this.box.on("focus", (_, cx) => {
      this.focused = true;
      cx.notify();
    });
    this.box.on("blur", (_, cx) => {
      this.focused = false;
      cx.notify();
    });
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

  // Lights flags that were not there on the last draw, once, then lets them
  // settle. The first draw lights nothing: those flags are not new.
  pulse(items, t) {
    const ids = items.map((it) => it.item);
    if (this.seen === null || t.reduceMotion) {
      this.seen = new Set(ids);
      return;
    }
    const fresh = ids.filter((id) => !this.seen.has(id));
    for (const id of ids) this.seen.add(id);
    if (!fresh.length) return;
    for (const id of fresh) this.lit.add(id);
    this.cx.spawn(async (cx) => {
      await cx.sleep(PULSE_MS);
      for (const id of fresh) this.lit.delete(id);
      cx.notify();
    });
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const o = overseer();
    const root = v_flex().size_full().min_h(0).bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    if (core().state !== "connected") {
      return root.child(div().p(px(16)).text_color(tok.muted).child("Waiting for the core. The Overseer appears once it is connected."));
    }
    const c = o.conversation;
    const items = [...o.items].sort((a, b) => a.atMs - b.atMs);
    this.pulse(items, t);

    // --- The header: who it is, what it is doing, who leads.
    const state = o.willing === false ? "off" : c ? c.state : "idle";
    const stateTone = state === "thinking" ? "working" : state === "off" ? "failure" : "idle";
    const head = h_flex().flex_none().gap(px(12)).px(px(16)).h(px(48)).items_center().border_b_1().border_color(tok.hairline);
    head.child(div().text_size(px(size.title)).font_weight(600).child("Overseer"));
    head.child(this.status(state, stateTone, t));
    if (c && c.spentUsd > 0) head.child(div().font_family(t.fonts.mono).text_size(px(size.small)).text_color(tok.muted).child(`$${c.spentUsd.toFixed(2)}`));
    head.child(div().flex_1());
    for (const l of leads(o)) head.child(div().text_size(px(size.small)).text_color(tok.muted).truncate().child(l));
    if (items.length) head.child(this.status(`${items.length} need${items.length === 1 ? "s" : ""} you`, "signal", t));
    root.child(head);

    if (o.willing === false) {
      root.child(
        h_flex()
          .flex_none()
          .gap(px(12))
          .px(px(16))
          .py(px(8))
          .items_center()
          .bg(t.tones.failure.soft)
          .border_b_1()
          .border_color(tok.hairline)
          .child(div().flex_1().text_color(tok.text).child("The Overseer is off. It neither thinks nor wakes for what needs you."))
          .child(this.button("overseer-on", "Turn it on", true, () => run("overseer.willing", { willing: true }))),
      );
    }

    // --- Needs you: each item a flag with its answers as buttons.
    if (items.length) {
      const list = v_flex().id("needs-you").flex_none().max_h(px(300)).overflow_y_scroll().gap(px(8)).px(px(16)).py(px(12)).border_b_1().border_color(tok.hairline);
      list.child(
        h_flex()
          .gap(px(8))
          .items_center()
          .child(div().font_weight(600).text_color(t.tones.signal.ink).child("Needs you"))
          .child(div().font_family(t.fonts.mono).text_size(px(size.small)).text_color(tok.muted).child(String(items.length))),
      );
      for (const it of items) list.child(this.flag(it, t));
      root.child(list);
    }

    // --- The log: its end, or all of it scrolled.
    const lines = o.lines;
    const log = v_flex().id("conversation").flex_1().min_h(0).px(px(16)).pb(px(12));
    if (this.history) log.overflow_y_scroll();
    else log.justify_end().overflow_hidden();
    if (!lines.length) {
      log.child(
        v_flex()
          .gap(px(4))
          .max_w(px(MEASURE))
          .child(div().text_size(px(size.title)).font_weight(500).child("Say what you want built."))
          .child(div().text_color(tok.muted).child("For example: add offline mode. The Overseer plans it, makes the tasks and sends agents, and flags you down here when something needs you.")),
      );
    }
    let last = null;
    for (const l of lines) {
      const who = speakerOf(l);
      log.child(this.line(l, t, who !== last || who === "report"));
      last = who;
    }
    if (c && c.state === "thinking") {
      log.child(this.row(t, "", "", div().text_color(t.tones.working.ink).child("Thinking…"), true));
    }
    root.child(log);

    // --- The box.
    const foot = v_flex().flex_none().gap(px(8)).px(px(16)).pt(px(8)).pb(px(12)).border_t_1().border_color(tok.hairline);
    const bar = h_flex().h(px(24)).gap(px(8)).items_center().text_size(px(size.small)).text_color(tok.muted);
    if (this.replyTo) {
      bar.child(div().flex_none().size(px(8)).rounded(px(4)).bg(t.tones.signal.tone));
      bar.child(div().min_w(0).text_color(tok.text).truncate().child(`Replying to: ${whatOf(this.replyTo)}`));
      bar.child(
        this.button("reply-cancel", "Cancel", false, (_, cx) => {
          this.replyTo = null;
          cx.notify();
        }, true),
      );
    } else {
      bar.child(div().child("Enter sends to the Overseer"));
    }
    bar.child(div().flex_1());
    if (lines.length) {
      bar.child(
        this.button("history", this.history ? "Latest" : "Earlier lines", false, (_, cx) => {
          this.history = !this.history;
          cx.notify();
        }, true),
      );
    }
    foot.child(bar);
    foot.child(
      div()
        .id("overseer-box")
        .relative()
        .px(px(12))
        .py(px(8))
        .rounded(px(t.radius.control))
        .border_1()
        .border_color(this.focused ? tok.focus : tok.control)
        .bg(tok.base)
        .child(Input.new(this.box))
        .child(Mark.new("overseer-box")),
    );
    if (this.error) foot.child(div().text_size(px(size.small)).text_color(t.tones.failure.ink).child(this.error));
    root.child(foot);
    return root;
  }

  // One thing waiting on the person: a signal bar, what it is in plain
  // words, where it comes from, and its answers, the first one primary.
  flag(it, t) {
    const tok = t.tokens;
    const size = t.text;
    const lit = this.lit.has(it.item);
    const label = it.gateType === "tool-approval" ? "Tool approval" : KINDS[it.kind] ?? it.kind;
    const about = it.project && it.task ? task(it.project, it.task) : null;
    const where = h_flex().gap(px(8)).items_center().text_size(px(size.small)).text_color(tok.muted);
    where.child(div().flex_none().text_color(t.tones.signal.ink).font_weight(500).child(label));
    if (about?.fields?.title) where.child(div().min_w(0).truncate().text_color(tok.textSoft).child(about.fields.title));
    if (it.task) where.child(div().flex_none().font_family(t.fonts.mono).child(it.task));
    where.child(div().flex_1());
    where.child(div().flex_none().font_family(t.fonts.mono).child(clock(it.atMs)));
    const buttons = h_flex().gap(px(8)).flex_wrap();
    it.choices.forEach((choice, i) =>
      buttons.child(this.button(`answer-${it.item}-${choice}`, sentence(choice), i === 0, (_, cx) => this.answer(it, choice, cx))),
    );
    return h_flex()
      .id(`item-${it.item}`)
      .flex_none()
      .rounded(px(t.radius.control))
      .overflow_hidden()
      .border_1()
      .border_color(lit ? t.tones.signal.tone : t.tones.signal.line)
      .bg(lit ? t.tones.signal.soft : tok.raised)
      .child(div().w(px(4)).flex_none().bg(t.tones.signal.tone))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(px(8))
          .px(px(12))
          .py(px(8))
          .child(where)
          .child(div().max_w(px(MEASURE)).font_weight(500).child(whatOf(it)))
          .child(buttons),
      );
  }

  // One row of the log: the gutter (speaker over time) and the text column.
  // Only the first row of a speaker's run names them.
  row(t, who, when, body, first, whoColor) {
    const tok = t.tokens;
    const gutter = v_flex().w(px(GUTTER)).flex_none().font_family(t.fonts.mono).text_size(px(t.text.small)).line_height(1.625).text_color(tok.muted);
    if (first && who) gutter.child(div().text_color(whoColor ?? tok.muted).child(who));
    else if (when) gutter.child(div().child(when));
    if (first && who && when) gutter.child(div().child(when));
    return h_flex()
      .flex_none()
      .items_start()
      .pt(px(first ? 12 : 4))
      .child(gutter)
      .child(div().flex_1().min_w(0).child(body));
  }

  // One line of the log, by who said it.
  line(l, t, first) {
    const tok = t.tokens;
    const when = first ? clock(l.atMs) : "";
    const quiet = (text) => div().max_w(px(MEASURE)).font_family(t.fonts.mono).text_size(px(t.text.small)).line_height(1.625).text_color(tok.muted).truncate().child(text);
    const words = (text) => div().max_w(px(MEASURE)).line_height(1.5).child(text);
    switch (speakerOf(l)) {
      case "user":
        return this.row(t, SPEAKERS.user, when, words(l.text), first, tok.textSoft).id(`line-${l.n}`);
      case "report":
        return this.row(
          t,
          SPEAKERS.report,
          clock(l.atMs),
          h_flex()
            .max_w(px(MEASURE))
            .child(div().w(px(3)).flex_none().rounded(px(2)).bg(t.tones.signal.tone))
            .child(words(l.text).pl(px(12))),
          true,
          t.tones.signal.ink,
        ).id(`line-${l.n}`);
      case "quiet":
        return this.row(t, "", when, quiet(toolLine(l)), first).id(`line-${l.n}`);
      default:
        return this.row(t, SPEAKERS.assistant, when, words(l.text), first, tok.accentInk).id(`line-${l.n}`);
    }
  }

  // A status: a dot and a word, in a tone.
  status(word, tone, t) {
    return h_flex()
      .flex_none()
      .gap(px(6))
      .items_center()
      .child(div().size(px(8)).rounded(px(4)).bg(t.tones[tone].tone))
      .child(div().text_size(px(t.text.small)).text_color(t.tones[tone].ink).child(word));
  }

  // A button: the primary one is the accent, filled; the rest sit on the
  // raised surface. `small` is for the quiet controls by the box.
  button(id, label, primary, onClick, small) {
    const t = theme();
    const tok = t.tokens;
    return div()
      .id(id)
      .relative()
      .flex_none()
      .flex()
      .items_center()
      .px(px(small ? 8 : 12))
      .h(px(small ? 24 : 28))
      .rounded(px(t.radius.control))
      .text_size(px(small ? t.text.small : t.text.body))
      .font_weight(500)
      .cursor_pointer()
      .border_1()
      .border_color(primary ? tok.accent : tok.hairlineStrong)
      .bg(primary ? tok.accent : tok.raised)
      .text_color(primary ? tok.onAccent : tok.text)
      .hover((el) => (primary ? el.opacity(0.9) : el.bg(tok.raisedHover)))
      .on_click(onClick)
      .child(label)
      .child(Mark.new(id));
  }
}

// Who a line is from, as the log groups them: `quiet` for tool calls, what
// tools answered and system notices, which are one muted line each.
function speakerOf(l) {
  if (l.role === "user" || l.role === "report") return l.role;
  if (l.role === "assistant" && !/^[\w.]+ said: [{[]/.test(l.text)) return "assistant";
  return "quiet";
}

// A quiet line's text: a tool call without its server prefix.
function toolLine(l) {
  return l.text.replace(/^mcp__dispatch__/, "").replace(/^System: /, "");
}

// What a waiting item asks, in plain words: the agent's question or the
// tool it wants, else what the core says to do.
function whatOf(it) {
  const asked = it.asked;
  if (asked?.tool) return `Wants to use ${asked.tool}: ${asked.text}`;
  if (asked?.text) return asked.text;
  return it.todo;
}

// A choice as a button reads it: `approve-session` is "Approve session".
function sentence(choice) {
  const s = String(choice).replace(/[-_]/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// A time of day, `14:05`, or nothing.
function clock(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const two = (n) => String(n).padStart(2, "0");
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

// Who leads each shared project, in words: this core, or a teammate's
// (named by its machine id, as their sessions name it).
function leads(o) {
  return o.leads
    .filter((p) => p.lead)
    .map((p) => `${p.name} led by ${p.lead.core === o.machine ? "this core" : `a teammate's core, ${p.lead.core}`}`);
}
