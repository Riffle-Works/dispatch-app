// The Overseer: talk to it in the middle of the window. Type what you want
// and press Enter; it plans, makes the tasks and sends agents, and flags you
// down when something needs you (those flags and their answers are in
// Coming in, on the left). With nothing said yet it asks what to work on and
// offers a few starting questions. The pickers under the box choose the
// agent and model a new conversation opens with.
//
// The conversation reads as a log: who spoke and when in a narrow gutter,
// the words beside it, one column of readable width. What the Overseer did
// (its tool calls) reads as plain steps ("Sent an agent on …") and its flags
// as sentences about the task; a click shows the raw call or line.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { overseer, core, args, theme, px, run, call, Mark } from "dispatch";
import { chip, link, needs, flagged, step, stepLine, raw, clock } from "./ui.js";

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
    this.open = new Set(); // steps and flags shown raw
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
          .child(chip("overseer-on", "Turn it on", () => run("overseer.willing", { willing: true }), { primary: true })),
      );
    }

    // --- The log: its end, or all of it scrolled.
    const lines = o.lines;
    const log = v_flex().id("conversation").flex_1().min_h(0).pb(px(12));
    if (this.history) log.overflow_y_scroll();
    else log.justify_end().overflow_hidden();
    let last = null;
    for (const e of entries(lines)) {
      const who = e.kind === "you" ? "user" : e.kind === "flag" ? "report" : "assistant";
      log.child(this.entry(e, t, o.items, who !== last || who === "report"));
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
              .children(STARTERS.map((s, i) => chip(`starter-${i}`, s, (_, cx) => this.send(s, cx)))),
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
        bar.child(div().min_w(0).text_color(tok.text).truncate().child(`Replying to: ${needs(this.replyTo).says}`));
        bar.child(
          link("reply-cancel", "Cancel", (_, cx) => {
            this.replyTo = null;
            cx.notify();
          }),
        );
      }
      bar.child(div().flex_1());
      if (lines.length) {
        bar.child(
          link("history", this.history ? "Latest" : "Earlier lines", (_, cx) => {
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

  // One entry of the log: the person's words, the Overseer's, a step it
  // took, or a flag; a step or flag opens to its raw text.
  entry(e, t, items, first) {
    const tok = t.tokens;
    const when = first ? clock(e.at) : "";
    const words = (text) => div().line_height(1.55).child(text);
    const toggle = (body, rawText) => {
      const isOpen = this.open.has(e.key);
      const el = v_flex()
        .id(`open-${e.key}`)
        .cursor_pointer()
        .on_click((_, cx) => {
          if (this.open.has(e.key)) this.open.delete(e.key);
          else this.open.add(e.key);
          cx.notify();
        })
        .child(body);
      return isOpen ? el.child(raw(rawText)) : el;
    };
    switch (e.kind) {
      case "you":
        return this.row(t, SPEAKERS.user, when, words(e.text), first, tok.text).id(`line-${e.n}`);
      case "says":
        return this.row(t, SPEAKERS.assistant, when, words(e.text), first, tok.accentInk).id(`line-${e.n}`);
      case "step": {
        const s = step(e.name, e.rawIn, e.rawOut);
        const line = h_flex()
          .gap(px(8))
          .items_center()
          .text_color(tok.textSoft)
          .child(div().w(px(10)).flex_none().text_size(px(t.text.small)).text_color(tok.muted).child(this.open.has(e.key) ? "–" : "+"))
          .child(stepLine(s).flex_1());
        const rawText = [e.rawIn ? `${e.name} ${e.rawIn}` : e.name, e.rawOut ? `said: ${e.rawOut}` : null].filter(Boolean).join("\n\n");
        return this.row(t, SPEAKERS.assistant, when, toggle(line, rawText), first, tok.accentInk).id(`line-${e.n}`);
      }
      case "quiet":
        return this.row(t, "", when, div().text_size(px(t.text.small)).text_color(tok.muted).truncate().child(e.text), first).id(`line-${e.n}`);
      case "flag": {
        const f = flagged(e.text, items);
        const body = h_flex()
          .items_start()
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .pl(px(12))
              .border_l(px(3))
              .border_color(t.tones.signal.tone)
              .gap(px(2))
              .children(f.title ? [div().font_weight(500).truncate().child(f.title)] : [])
              .child(words(f.says))
              .child(
                h_flex()
                  .gap(px(4))
                  .children(f.open ? [link(`flag-open-${e.n}`, f.open[0] === "run.open" ? "Open the run" : "Open the task", () => run(f.open[0], f.open[1]), { accent: true })] : [])
                  .child(
                    link(`flag-raw-${e.n}`, this.open.has(e.key) ? "Hide the core's line" : "The core's line", (_, cx) => {
                      if (this.open.has(e.key)) this.open.delete(e.key);
                      else this.open.add(e.key);
                      cx.notify();
                    }),
                  ),
              )
              .children(this.open.has(e.key) ? [raw(e.text)] : []),
          );
        return this.row(t, SPEAKERS.report, clock(e.at), body, true, t.tones.signal.ink).id(`line-${e.n}`);
      }
      default:
        return div();
    }
  }
}

// The log's lines as entries: the person's words, the Overseer's words, its
// tool calls each paired with what the tool answered, quiet notices, and
// flags. "Claude Code started" notices are left out.
function entries(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const base = { n: l.n, at: l.atMs, key: `l-${l.n}` };
    if (l.role === "user") out.push({ ...base, kind: "you", text: l.text });
    else if (l.role === "report") out.push({ ...base, kind: "flag", text: l.text });
    else if (l.role === "tool" || /^mcp__\w+ /.test(l.text)) {
      const [, name = l.text, rest = ""] = /^(\S+)\s*([\s\S]*)$/.exec(l.text) ?? [];
      const short = name.replace(/^mcp__[^_]+__/, "");
      const next = lines[i + 1];
      const said = next && next.role !== "user" && next.text.startsWith(`${short} said: `) ? next.text.slice(short.length + 7) : null;
      if (said !== null) i++;
      out.push({ ...base, kind: "step", name: short, rawIn: rest, rawOut: said });
    } else if (/^[\w.]+ said: [{[]/.test(l.text)) {
      const short = l.text.slice(0, l.text.indexOf(" said: "));
      const said = l.text.slice(short.length + 7);
      out.push({ ...base, kind: "step", name: short, rawIn: "", rawOut: said });
    } else if (l.role === "assistant") out.push({ ...base, kind: "says", text: l.text });
    else if (!/started/i.test(l.text)) out.push({ ...base, kind: "quiet", text: l.text.replace(/^System: /, "") });
  }
  return out;
}
