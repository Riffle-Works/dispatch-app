// The Overseer: talk to it in the middle of the window. Type what you want
// and press Enter; it plans, makes the tasks and sends agents, and flags you
// down when something needs you (those flags and their answers are in
// Coming in, on the left). With nothing said yet it asks what to work on and
// offers a few starting questions. The pickers under the box choose the
// agent and model a new conversation opens with.
//
// The conversation reads as a log: who spoke and when in a narrow gutter,
// the words beside it, one column of readable width.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { overseer, core, args, theme, px, run, call, Mark } from "dispatch";

// How each speaker is named in the gutter.
const SPEAKERS = { user: "You", assistant: "Overseer", report: "Flag" };

// Questions to start from, sent as they are.
const STARTERS = ["What needs me?", "Plan a milestone", "What blocks the release?", "What landed today?"];

// The agents and models a new conversation can open with; `null` is the
// agent's own default.
const AGENTS = [["claude", "Claude"], ["codex", "Codex"]];
const MODELS = [[null, "Default model"], ["claude-opus-5-5", "Opus 5.5"], ["claude-sonnet-5-5", "Sonnet 5.5"], ["claude-haiku-5-5", "Haiku 5.5"]];

// The gutter's width, and the widest the column grows, in points.
const GUTTER = 76;
const COLUMN = 680;

export default class Overseer extends View {
  init(_props, cx) {
    this.cx = cx;
    this.replyTo = null; // a question being answered from the box
    this.history = false; // the whole conversation, scrolled, instead of its end
    this.error = null;
    this.focused = false;
    this.agent = Number(localStorage.getItem("overseer.agent") ?? 0);
    this.model = Number(localStorage.getItem("overseer.model") ?? 0);
    this.box = InputState.new({ placeholder: "say something" });
    this.box.on("submit", (_, cx) => this.send(this.box.value(), cx));
    this.box.on("focus", (_, cx) => {
      this.focused = true;
      cx.notify();
    });
    this.box.on("blur", (_, cx) => {
      this.focused = false;
      cx.notify();
    });
  }

  // Sends `text`: an answer to the question being replied to, or a line to
  // the Overseer (opening a conversation, with the chosen agent and model,
  // when none is open).
  send(text, cx) {
    text = String(text).trim();
    if (!text) return;
    this.box.set_value("");
    const reply = this.replyTo;
    this.replyTo = null;
    if (reply) {
      run("overseer.answer", { item: reply.item, choice: "reply", body: text });
      cx.notify();
      return;
    }
    const agent = AGENTS[this.agent % AGENTS.length][0];
    const model = MODELS[this.model % MODELS.length][0];
    this.cx.spawn(async (cx) => {
      try {
        let c = overseer().conversation;
        if (!c || c.state === "ended") c = await call("overseer.open", model ? { agent, model } : { agent });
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

  // Takes a question to answer from `panel.show {mod: "overseer", args:
  // {reply: item}}`, once per request.
  applyArgs() {
    const a = args("overseer");
    const key = JSON.stringify(a);
    if (key === this.applied) return;
    this.applied = key;
    if (a.reply) this.replyTo = a.reply;
  }

  render(cx) {
    this.applyArgs();
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const o = overseer();
    const root = v_flex().size_full().min_h(0).bg(tok.panel).text_color(tok.text).text_size(px(size.body)).items_center();
    const column = v_flex().size_full().min_h(0).max_w(px(COLUMN)).px(px(16));
    if (core().state !== "connected") {
      return root.child(div().p(px(16)).text_color(tok.muted).child("Waiting for the core. The Overseer appears once it is connected."));
    }
    const c = o.conversation;

    if (o.willing === false) {
      column.child(
        h_flex()
          .flex_none()
          .mt(px(12))
          .gap(px(12))
          .px(px(12))
          .py(px(8))
          .items_center()
          .rounded(px(8))
          .bg(t.tones.failure.soft)
          .child(div().flex_1().child("The Overseer is off. It neither thinks nor wakes for what needs you."))
          .child(this.chip("overseer-on", "Turn it on", true, () => run("overseer.willing", { willing: true }))),
      );
    }

    // --- The log: its end, or all of it scrolled.
    const lines = o.lines;
    const log = v_flex().id("conversation").flex_1().min_h(0).pb(px(12));
    if (this.history) log.overflow_y_scroll();
    else log.justify_end().overflow_hidden();
    let last = null;
    for (const l of lines) {
      const who = speakerOf(l);
      log.child(this.line(l, t, who !== last || who === "report"));
      last = who;
    }
    if (c && c.state === "thinking") {
      log.child(this.row(t, "", "", div().text_color(t.tones.working.ink).child("Thinking…"), true));
    }
    if (!lines.length) {
      log.child(
        v_flex()
          .gap(px(6))
          .pb(px(4))
          .child(div().text_size(px(size.title)).font_weight(500).child("What should we work on?"))
          .child(div().text_color(tok.muted).child("Ask about runs, tasks or the code. Anything that changes the project waits for your approval."))
          .child(
            h_flex()
              .mt(px(8))
              .gap(px(8))
              .flex_wrap()
              .children(STARTERS.map((s, i) => this.chip(`starter-${i}`, s, false, (_, cx) => this.send(s, cx)))),
          ),
      );
    }
    column.child(log);

    // --- The box, with the agent and model pickers and send.
    const foot = v_flex().flex_none().gap(px(6)).pb(px(16));
    if (this.replyTo || lines.length) {
      const bar = h_flex().h(px(24)).gap(px(8)).items_center().text_size(px(size.small)).text_color(tok.muted);
      if (this.replyTo) {
        bar.child(div().flex_none().size(px(8)).rounded(px(4)).bg(t.tones.signal.tone));
        bar.child(div().min_w(0).text_color(tok.text).truncate().child(`Replying to: ${whatOf(this.replyTo)}`));
        bar.child(
          this.link("reply-cancel", "Cancel", (_, cx) => {
            this.replyTo = null;
            cx.notify();
          }),
        );
      }
      bar.child(div().flex_1());
      if (lines.length) {
        bar.child(
          this.link("history", this.history ? "Latest" : "Earlier lines", (_, cx) => {
            this.history = !this.history;
            cx.notify();
          }),
        );
      }
      foot.child(bar);
    }
    const picker = (id, options, index, key) =>
      h_flex()
        .id(id)
        .relative()
        .gap(px(4))
        .items_center()
        .h(px(26))
        .px(px(10))
        .rounded(px(13))
        .border_1()
        .border_color(tok.hairlineStrong)
        .bg(tok.raised)
        .text_size(px(size.small))
        .cursor_pointer()
        .hover((el) => el.bg(tok.raisedHover))
        .on_click((_, cx) => {
          this[key] = (index + 1) % options.length;
          localStorage.setItem(`overseer.${key}`, String(this[key]));
          cx.notify();
        })
        .child(options[index % options.length][1])
        .child(div().text_color(tok.muted).child("⌄"))
        .child(Mark.new(id));
    const value = this.box.value().trim();
    foot.child(
      v_flex()
        .id("overseer-compose")
        .gap(px(8))
        .px(px(10))
        .pt(px(10))
        .pb(px(8))
        .rounded(px(8))
        .border_1()
        .border_color(this.focused ? tok.focus : tok.hairlineStrong)
        .bg(tok.raised)
        .child(div().relative().px(px(2)).child(Input.new(this.box)).child(Mark.new("overseer-box")))
        .child(
          h_flex()
            .gap(px(6))
            .items_center()
            .child(picker("pick-model", MODELS, this.model, "model"))
            .child(picker("pick-agent", AGENTS, this.agent, "agent"))
            .child(div().flex_1())
            .child(
              div()
                .id("send")
                .size(px(26))
                .flex()
                .items_center()
                .justify_center()
                .rounded(px(13))
                .cursor_pointer()
                .bg(value ? tok.accent : tok.raisedHover)
                .text_color(value ? tok.onAccent : tok.muted)
                .on_click((_, cx) => this.send(this.box.value(), cx))
                .child("↑"),
            ),
        ),
    );
    if (this.error) foot.child(div().text_size(px(size.small)).text_color(t.tones.failure.ink).child(this.error));
    column.child(foot);
    return root.child(column);
  }

  // One row of the log: the gutter (speaker over time) and the text.
  // Only the first row of a speaker's run names them.
  row(t, who, when, body, first, whoColor) {
    const tok = t.tokens;
    const gutter = v_flex().w(px(GUTTER)).flex_none().text_size(px(t.text.small)).line_height(1.625).text_color(tok.muted);
    if (first && who) gutter.child(div().font_weight(500).text_color(whoColor ?? tok.muted).child(who));
    else if (when) gutter.child(div().child(when));
    if (first && who && when) gutter.child(div().child(when));
    return h_flex()
      .flex_none()
      .items_start()
      .pt(px(first ? 14 : 4))
      .child(gutter)
      .child(div().flex_1().min_w(0).child(body));
  }

  // One line of the log, by who said it.
  line(l, t, first) {
    const tok = t.tokens;
    const when = first ? clock(l.atMs) : "";
    const quiet = (text) => div().font_family(t.fonts.mono).text_size(px(t.text.small)).line_height(1.625).text_color(tok.muted).truncate().child(text);
    const words = (text) => div().line_height(1.55).child(text);
    switch (speakerOf(l)) {
      case "user":
        return this.row(t, SPEAKERS.user, when, words(l.text), first, tok.text).id(`line-${l.n}`);
      case "report":
        return this.row(
          t,
          SPEAKERS.report,
          clock(l.atMs),
          h_flex()
            .child(div().w(px(3)).flex_none().rounded(px(2)).bg(t.tones.signal.tone))
            .child(words(l.text).flex_1().min_w(0).pl(px(12))),
          true,
          t.tones.signal.ink,
        ).id(`line-${l.n}`);
      case "quiet":
        return this.row(t, "", when, quiet(toolLine(l)), first).id(`line-${l.n}`);
      default:
        return this.row(t, SPEAKERS.assistant, when, words(l.text), first, tok.accentInk).id(`line-${l.n}`);
    }
  }

  // A rounded chip: a starting question, or the primary action in the accent.
  chip(id, label, primary, onClick) {
    const t = theme();
    const tok = t.tokens;
    return div()
      .id(id)
      .relative()
      .flex_none()
      .flex()
      .items_center()
      .h(px(28))
      .px(px(10))
      .rounded(px(14))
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

  // A quiet text control by the box.
  link(id, label, onClick) {
    const tok = theme().tokens;
    return div()
      .id(id)
      .relative()
      .flex_none()
      .px(px(6))
      .h(px(22))
      .flex()
      .items_center()
      .rounded(px(theme().radius.control))
      .cursor_pointer()
      .hover((el) => el.bg(tok.raised).text_color(tok.text))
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

// What a waiting item asks, in plain words.
function whatOf(it) {
  if (it.asked?.tool) return `Wants to use ${it.asked.tool}: ${it.asked.text}`;
  if (it.asked?.text) return it.asked.text;
  return it.todo;
}

// A time of day, `14:05`, or nothing.
function clock(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const two = (n) => String(n).padStart(2, "0");
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}
