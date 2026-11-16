// The Overseer: talk to it in the middle of the window. Type what you want
// and press Enter; it plans, makes the tasks and sends agents, and flags you
// down when something needs you (those flags and their answers are in
// Coming in, on the left). With nothing said yet it asks what to work on and
// offers a few starting questions. Under the box, the model a new
// conversation opens with and the mode: Default (it asks before acting
// unless you asked for that action) or Auto for an hour (the core grants it
// the everyday actions, so it acts without asking). Plans, top right, opens
// the projects and their milestones.
//
// On the first start it says what it is and that this app is files you can
// have an agent change: a chip puts an example into the box addressed to
// your coding agent, which then runs in a terminal in the app folder
// (`app.customize`). Settings › Customize this app shows it again.
//
// The conversation reads as a log: who spoke and when in a narrow gutter,
// the words beside it, one column of readable width. What the Overseer did
// (its tool calls) reads as plain steps ("Sent an agent on …") and its flags
// as sentences about the task; a click shows the raw call or line.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { overseer, core, args, app, theme, px, run, call, Mark } from "dispatch";
import { chip, link, icon, needs, flagged, step, stepLine, raw, clock } from "./ui.js";

// How each speaker is named in the gutter.
const SPEAKERS = { user: "You", assistant: "Overseer", report: "Flag" };

// Questions to start from, sent as they are.
const STARTERS = ["What needs me?", "Plan a milestone", "What blocks the release?", "What landed today?"];

// What the welcome offers to change, put in the box for the coding agent.
const CUSTOMIZE = ["Move Going out to the left", "Add a panel that shows my open pull requests", "Make the dark theme warmer"];

// The models a new conversation can open with; `null` is the agent's own
// default (Claude Code's configured model).
const MODELS = [["claude-opus-5-5", "Opus 5.5"], ["claude-sonnet-5-5", "Sonnet 5.5"], ["claude-haiku-5-5", "Haiku 5.5"], [null, "Agent's default"]];

// The modes: Default asks before acting; Auto grants the everyday actions
// for an hour (`overseer.grant`), which the core then takes without asking.
const AUTO = ["dispatch", "create-task", "create-plan", "edit-task", "message-run", "send-back"];
const AUTO_MINUTES = 60;

// The gutter's width, and the widest the column grows, in points.
const GUTTER = 76;
const COLUMN = 680;

// The welcome's key in localStorage; "dismissed" once it is closed.
const WELCOME = "overseer.welcome";

export default class Overseer extends View {
  init(_props, cx) {
    this.cx = cx;
    this.replyTo = null; // a question being answered from the box
    this.toAgent = false; // the box is addressed to the coding agent, to change the app
    this.history = false; // the whole conversation, scrolled, instead of its end
    this.open = new Set(); // steps and flags shown raw
    this.error = null;
    this.focused = false;
    this.model = Number(localStorage.getItem("overseer.model") ?? 0);
    this.auto = false;
    this.box = InputState.new({ placeholder: "say something" });
    this.box.on("submit", (_, cx) => this.send(this.box.value(), cx));
    this.box.on("change", (_, cx) => cx.notify());
    this.box.on("focus", (_, cx) => {
      this.focused = true;
      cx.notify();
    });
    this.box.on("blur", (_, cx) => {
      this.focused = false;
      cx.notify();
    });
    this.readMode();
  }

  // Reads whether the Auto grants are in force.
  readMode() {
    this.cx.spawn(async (cx) => {
      try {
        const g = await call("overseer.grants", {});
        const kinds = (g.grants ?? []).map((x) => (Array.isArray(x) ? x[0] : x.kind));
        this.auto = AUTO.every((k) => kinds.includes(k));
        cx.notify();
      } catch (_) {
        // Without a core the mode reads Default.
      }
    });
  }

  // Switches between Default and Auto by granting or withdrawing the
  // everyday actions.
  toggleMode() {
    const on = !this.auto;
    this.auto = on;
    this.cx.spawn(async (cx) => {
      try {
        for (const kind of AUTO) {
          if (on) await call("overseer.grant", { kind, minutes: AUTO_MINUTES });
          else await call("overseer.revoke", { kind });
        }
        this.error = null;
      } catch (e) {
        this.error = `The mode did not change: ${e}`;
      }
      this.readMode();
      cx.notify();
    });
  }

  // Sends `text`: to the coding agent (to change the app), an answer to the
  // question being replied to, or a line to the Overseer (opening a
  // conversation, with the chosen agent and model, when none is open).
  send(text, cx) {
    text = String(text).trim();
    if (!text) return;
    this.box.set_value("");
    if (this.toAgent) {
      this.toAgent = false;
      run("app.customize", { prompt: text, agent: agentName() });
      cx.notify();
      return;
    }
    const reply = this.replyTo;
    this.replyTo = null;
    if (reply) {
      run("overseer.answer", { item: reply.item, choice: "reply", body: text });
      cx.notify();
      return;
    }
    const agent = agentName();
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

  // Takes a question to answer (`{reply: item}`) or the welcome to show
  // again (`{welcome: true}`) from `panel.show {mod: "overseer", args}`,
  // once per request.
  applyArgs() {
    const a = args("overseer");
    const key = JSON.stringify(a);
    if (key === this.applied) return;
    this.applied = key;
    if (a.reply) {
      this.replyTo = a.reply;
      this.toAgent = false;
    }
    if (a.welcome) localStorage.removeItem(WELCOME);
  }

  render(cx) {
    this.applyArgs();
    this.model = Number(localStorage.getItem("overseer.model") ?? 0); // Settings may change it
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const o = overseer();
    const root = v_flex().size_full().min_h(0).bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    const column = v_flex().flex_1().h_full().min_h(0).w_full().max_w(px(COLUMN)).px(px(16));
    // --- Plans, over the conversation's right edge.
    root.child(
      h_flex()
        .flex_none()
        .h(px(40))
        .px(px(16))
        .items_center()
        .justify_end()
        .child(
          h_flex()
            .id("plans")
            .relative()
            .h(px(26))
            .px(px(8))
            .gap(px(6))
            .items_center()
            .rounded(px(t.radius.control))
            .cursor_pointer()
            .text_size(px(size.small))
            .text_color(tok.textSoft)
            .hover((el) => el.bg(tok.raised).text_color(tok.text))
            .on_click(() => run("panel.show", { mod: "projects" }))
            .child(icon("plans", 14))
            .child("Plans")
            .child(Mark.new("plans")),
        ),
    );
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
    if (localStorage.getItem(WELCOME) !== "dismissed") log.child(this.welcome(t));
    if (!lines.length) {
      log.child(
        v_flex()
          .gap(px(4))
          .pb(px(4))
          .child(div().text_size(px(size.title)).font_weight(500).child("What should we work on?"))
          .child(div().text_color(tok.textSoft).line_height(1.45).child("Ask about runs, tasks or the code. Anything that changes the project waits for your approval."))
          .child(
            h_flex()
              .mt(px(10))
              .gap(px(6))
              .flex_wrap()
              .children(STARTERS.map((s, i) => chip(`starter-${i}`, s, (_, cx) => this.send(s, cx), { small: true }))),
          ),
      );
    }
    column.child(log);
    column.child(this.composer(t, lines));
    return root.child(h_flex().flex_1().min_h(0).justify_center().child(column));
  }

  // The first-run welcome: what the Overseer is, and that this app is files
  // an agent can change, with examples that fill the box.
  welcome(t) {
    const tok = t.tokens;
    const size = t.text;
    const home = String(app()?.home ?? "").replace(/^\/(Users|home)\/[^/]+/, "~");
    return v_flex()
      .id("welcome")
      .flex_none()
      .mb(px(16))
      .p(px(14))
      .gap(px(8))
      .rounded(px(t.radius.panel))
      .border_1()
      .border_color(tok.hairline)
      .bg(tok.raised)
      .child(
        h_flex()
          .gap(px(8))
          .items_center()
          .child(icon("sparkle", 15, tok.accentInk))
          .child(div().flex_1().font_weight(600).child("Welcome to Dispatch"))
          .child(
            link("welcome-dismiss", "Dismiss", (_, cx) => {
              localStorage.setItem(WELCOME, "dismissed");
              cx.notify();
            }),
          ),
      )
      .child(div().line_height(1.5).text_color(tok.textSoft).child("This is your Overseer. Tell it what you want: it plans the work, makes tasks, sends agents to do them, and flags you in Coming in when something needs you."))
      .child(
        h_flex()
          .gap(px(6))
          .flex_wrap()
          .items_center()
          .child(div().text_color(tok.textSoft).child("First:"))
          .child(chip("welcome-add-project", "Add a project", () => run("app.addProject"), { small: true }))
          .child(chip("welcome-linear", "Connect Linear", () => run("panel.show", { mod: "settings" }), { small: true })),
      )
      .child(
        div()
          .line_height(1.5)
          .text_color(tok.textSoft)
          .child(`Every panel in this window is a small JavaScript file, and every theme a JSON file, in ${home}. Ask Claude or Codex to change any of it; the window reloads as they save.`),
      )
      .child(
        h_flex()
          .mt(px(4))
          .gap(px(6))
          .flex_wrap()
          .children(
            CUSTOMIZE.map((s, i) =>
              chip(
                `customize-${i}`,
                s,
                (_, cx) => {
                  this.box.set_value(s);
                  this.toAgent = true;
                  this.replyTo = null;
                  cx.notify();
                },
                { small: true },
              ),
            ),
          ),
      );
  }

  // The box: who it is addressed to when that is not the Overseer, the
  // model and mode pickers, and send.
  composer(t, lines) {
    const tok = t.tokens;
    const size = t.text;
    const foot = v_flex().flex_none().gap(px(6)).pb(px(16));
    if (this.replyTo || this.toAgent || lines.length) {
      const bar = h_flex().h(px(24)).gap(px(8)).items_center().text_size(px(size.small)).text_color(tok.muted);
      const cancel = link("reply-cancel", "Cancel", (_, cx) => {
        this.replyTo = null;
        this.toAgent = false;
        cx.notify();
      });
      if (this.toAgent) {
        bar.child(icon("sparkle", 13, tok.accentInk));
        bar.child(div().min_w(0).text_color(tok.text).truncate().child(`To ${agentName() === "codex" ? "Codex" : "Claude"}, in a terminal in the app folder`));
        bar.child(cancel);
      } else if (this.replyTo) {
        bar.child(div().flex_none().size(px(8)).rounded(px(4)).bg(t.tones.signal.tone));
        bar.child(div().min_w(0).text_color(tok.text).truncate().child(`Replying to: ${needs(this.replyTo).says}`));
        bar.child(cancel);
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
    const picker = (id, label, onClick) =>
      h_flex()
        .id(id)
        .relative()
        .gap(px(6))
        .items_center()
        .h(px(26))
        .pl(px(9))
        .pr(px(6))
        .min_w(px(96))
        .rounded(px(t.radius.control))
        .border_1()
        .border_color(tok.hairlineStrong)
        .bg(tok.panel)
        .text_size(px(size.small))
        .cursor_pointer()
        .hover((el) => el.bg(tok.raised))
        .on_click(onClick)
        .child(div().flex_1().child(label))
        .child(icon("down", 13, tok.muted))
        .child(Mark.new(id));
    const value = this.box.value().trim();
    const c = overseer().conversation;
    const open = c && c.state !== "ended";
    // An open conversation shows the model it opened with; a pick applies
    // to the next one, and shows once this one ends.
    const modelLabel = open ? MODELS.find(([m]) => m === (c.model ?? null))?.[1] ?? String(c.model) : MODELS[this.model % MODELS.length][1];
    foot.child(
      v_flex()
        .id("overseer-compose")
        .gap(px(8))
        .px(px(10))
        .pt(px(10))
        .pb(px(8))
        .rounded(px(t.radius.panel))
        .border_1()
        .border_color(this.focused ? tok.focus : tok.hairlineStrong)
        .bg(tok.panel)
        .child(div().relative().px(px(2)).child(Input.new(this.box)).child(Mark.new("overseer-box")))
        .child(
          h_flex()
            .gap(px(6))
            .items_center()
            .child(
              picker("pick-model", modelLabel, (_, cx) => {
                this.model = (this.model + 1) % MODELS.length;
                localStorage.setItem("overseer.model", String(this.model));
                cx.notify();
              }),
            )
            .child(picker("pick-mode", this.auto ? "Auto · 1h" : "Default", () => this.toggleMode()))
            .child(div().flex_1())
            .child(
              div()
                .id("send")
                .relative()
                .size(px(26))
                .flex()
                .items_center()
                .justify_center()
                .rounded(px(t.radius.control))
                .cursor_pointer()
                .bg(tok.accent)
                .opacity(value ? 1 : 0.45)
                .text_color(tok.onAccent)
                .on_click((_, cx) => this.send(this.box.value(), cx))
                .child(icon("up", 14))
                .child(Mark.new("send")),
            ),
        ),
    );
    if (this.error) foot.child(div().text_size(px(size.small)).text_color(t.tones.failure.ink).child(this.error));
    return foot;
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

// The agent the Overseer and the app's changes run on: `claude` or `codex`,
// chosen in Settings.
function agentName() {
  return localStorage.getItem("overseer.agent") === "codex" ? "codex" : "claude";
}
