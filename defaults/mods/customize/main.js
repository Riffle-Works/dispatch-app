// Change it with an agent: the middle of Customize. Say what should change
// and the person's coding agent (Claude or Codex, picked here and in
// Settings) starts in a terminal the core holds, in the app folder, with
// those words (`app.customize`). Its conversation then fills this place,
// typed into directly or through the box under it (`terminal.send`). The
// agent reads AGENTS.md there, edits the files, and the window reloads as
// it saves; what changed shows on the right, with undo.
//
// `panel.show {mod: "customize", args: {draft}}` puts words in the box
// (What you can change does, for "Ask the agent"); `terminal.open {terminal,
// mod: "customize"}` shows that conversation here.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { terminals, args, app, core, theme, px, run, Terminal, Mark } from "dispatch";
import { chip, link, icon, button, ago } from "./ui.js";

// Things to ask for, by what they change. A chip puts its words in the box.
const EXAMPLES = [
  ["Layout", ["Move Going out to the left", "Give the Overseer the whole middle"]],
  ["Panels", ["Add a panel that shows my open pull requests", "Put today's date and a clock in the sidebar", "Give the board a compact mode, one line per issue"]],
  ["Look", ["Make the dark theme warmer", "Use a bigger type size for the conversation"]],
  ["Keys", ["Bind g b to the board", "Make cmd-k jump to search"]],
];

// The names `app.customize` gives its terminals end so.
const OURS = /-changes-the-app$/;

function agentName() {
  return localStorage.getItem("overseer.agent") === "codex" ? "codex" : "claude";
}

function agentWords(a) {
  return a === "codex" ? "Codex" : "Claude";
}

export default class Customize extends View {
  init(_props, cx) {
    this.hidden = new Set(); // conversations put aside with New conversation
    this.draftSeen = null; // the last draft taken from args
    this.box = InputState.new({ placeholder: "What should change? Say it as you would to a person." });
    this.box.on("submit", (_, cx) => this.send(cx));
    this.box.on("change", (_, cx) => cx.notify());
  }

  // The conversation to show: the one asked for, else the newest live one
  // not put aside.
  shown() {
    const ours = terminals().filter((x) => OURS.test(x.name ?? ""));
    const asked = args("customize").terminal;
    const picked = asked && !this.hidden.has(asked) ? ours.find((x) => x.id === asked) : null;
    const live = ours.filter((x) => x.state === "live" && !this.hidden.has(x.id));
    return { ours, shown: picked ?? live[live.length - 1] ?? null };
  }

  // Sends the box: into the conversation shown when it is live, else a new
  // conversation with the agent picked.
  send(cx) {
    const text = String(this.box.value()).trim();
    if (!text) return;
    const { shown } = this.shown();
    if (shown && shown.state === "live") run("terminal.send", { terminal: shown.id, text, enter: true });
    else run("app.customize", { prompt: text, agent: agentName() });
    this.box.set_value("");
    cx.notify();
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const a = args("customize");
    if (a.draft && a.draft !== this.draftSeen) {
      this.draftSeen = a.draft;
      this.box.set_value(a.draft);
    }
    const connected = core().state === "connected";
    const { ours, shown } = connected ? this.shown() : { ours: [], shown: null };
    const agent = agentName();
    const root = v_flex().size_full().bg(tok.panel).text_color(tok.text).text_size(px(size.body));

    // --- The head: what this is, which agent, and the conversation's controls.
    const head = h_flex().flex_none().h(px(46)).px(px(16)).gap(px(8)).items_center().border_b_1().border_color(tok.hairline);
    head.child(div().flex_1().font_weight(600).child("Change it with an agent"));
    if (shown) {
      head.child(
        link("customize-new", "New conversation", (_, cx) => {
          this.hidden.add(shown.id);
          cx.notify();
        }),
      );
      if (shown.state === "live") head.child(link("customize-stop", "Stop", () => run("terminal.kill", { terminal: shown.id })));
    }
    head.child(div().w(px(8)));
    for (const name of ["claude", "codex"]) {
      head.child(
        chip(
          `customize-agent-${name}`,
          agentWords(name),
          (_, cx) => {
            localStorage.setItem("overseer.agent", name);
            cx.notify();
          },
          { small: true, primary: agent === name },
        ),
      );
    }
    root.child(head);

    if (!connected) {
      return root.child(div().p(px(24)).text_color(tok.muted).child("The agent runs in a terminal the core holds; it starts once a core is connected."));
    }
    if (shown) return root.child(this.conversation(t, shown)).child(this.composer(t, shown));
    return root.child(this.start(t, ours));
  }

  // The agent at work: its terminal, typed into directly.
  conversation(t, shown) {
    const tok = t.tokens;
    const size = t.text;
    const live = shown.state === "live";
    return v_flex()
      .flex_1()
      .min_h(0)
      .bg(tok.terminalBg)
      .child(
        h_flex()
          .flex_none()
          .h(px(28))
          .px(px(12))
          .gap(px(10))
          .items_center()
          .text_size(px(size.small))
          .text_color(tok.muted)
          .child(div().flex_none().size(px(8)).rounded(px(4)).bg(live ? t.tones.working.tone : t.tones.idle.tone))
          .child(div().flex_none().text_color(tok.terminalFg).child(live ? `${agentWords(shown.name?.startsWith("codex") ? "codex" : "claude")} is working in the app folder` : "This conversation ended"))
          .child(div().min_w(0).truncate().font_family(t.fonts.mono).child(shown.cwd ?? "")),
      )
      .child(div().flex_1().min_h(0).px(px(8)).pb(px(4)).child(Terminal.new("customize-agent", { terminal: shown.id })));
  }

  // Under a conversation: more words for it, and the examples.
  composer(t, shown) {
    const tok = t.tokens;
    const live = shown.state === "live";
    return v_flex()
      .flex_none()
      .px(px(16))
      .py(px(10))
      .gap(px(8))
      .border_t_1()
      .border_color(tok.hairline)
      .child(this.box_row(t, live ? "Send" : "Start again"))
      .child(this.examples(t, true));
  }

  // The box with its send button.
  box_row(t, words) {
    const tok = t.tokens;
    const value = String(this.box.value()).trim();
    return h_flex()
      .w_full()
      .gap(px(8))
      .items_center()
      .child(
        div()
          .id("customize-box-edge")
          .relative()
          .flex_1()
          .min_w(0)
          .px(px(10))
          .py(px(8))
          .rounded(px(t.radius.panel))
          .border_1()
          .border_color(tok.hairlineStrong)
          .bg(tok.panel)
          .child(Input.new(this.box))
          .child(Mark.new("customize-box")),
      )
      .child(button("customize-send", words, (_, cx) => this.send(cx), { primary: !!value }));
  }

  // The examples, by what they change; `compact` puts them on one line.
  examples(t, compact) {
    const tok = t.tokens;
    const size = t.text;
    const pick = (text) => (_, cx) => {
      this.box.set_value(text);
      cx.notify();
    };
    let i = 0;
    if (compact) {
      const row = h_flex().id("customize-examples").gap(px(6)).items_center().overflow_x_scroll();
      row.child(div().flex_none().text_size(px(size.small)).text_color(tok.muted).child("Try"));
      for (const [, list] of EXAMPLES) for (const text of list.slice(0, 1)) row.child(chip(`customize-example-${i++}`, text, pick(text), { small: true }));
      return row;
    }
    const out = v_flex().w_full().gap(px(12));
    for (const [group, list] of EXAMPLES) {
      out.child(
        v_flex()
          .w_full()
          .gap(px(6))
          .child(div().text_size(px(size.small)).font_weight(600).text_color(tok.muted).child(group))
          .child(h_flex().w_full().gap(px(6)).flex_wrap().children(list.map((text) => chip(`customize-example-${i++}`, text, pick(text), { small: true })))),
      );
    }
    return out;
  }

  // No conversation: what this is, the box, the examples, and earlier
  // conversations to read again.
  start(t, ours) {
    const tok = t.tokens;
    const size = t.text;
    const agent = agentWords(agentName());
    const page = v_flex().id("customize-start").flex_1().min_h(0).overflow_y_scroll().items_center().px(px(24)).py(px(36));
    const col = v_flex().w_full().max_w(px(680)).gap(px(18));
    col.child(
      v_flex()
        .gap(px(6))
        .child(h_flex().gap(px(8)).items_center().child(icon("sparkle", 18, tok.accentInk)).child(div().text_size(px(size.heading)).font_weight(600).child("What should change?")))
        .child(
          div()
            .text_color(tok.textSoft)
            .line_height(1.55)
            .child(
              `Every panel, theme, layout and key of this window is a file in the app folder. ${agent} starts in a terminal there with your words, reads AGENTS.md, and edits copies of what it changes. The window reloads as it saves, and each change shows on the right, where one click undoes it.`,
            ),
        ),
    );
    col.child(this.box_row(t, `Ask ${agent}`));
    col.child(this.examples(t, false));
    const earlier = ours.slice(-5).reverse();
    if (earlier.length) {
      const list = v_flex().gap(px(2)).child(div().pt(px(8)).pb(px(4)).text_size(px(size.small)).font_weight(600).text_color(tok.muted).child("Earlier conversations"));
      for (const x of earlier) {
        list.child(
          h_flex()
            .id(`customize-earlier-${x.id}`)
            .relative()
            .gap(px(10))
            .px(px(8))
            .h(px(30))
            .items_center()
            .rounded(px(t.radius.control))
            .cursor_pointer()
            .hover((el) => el.bg(tok.raised))
            .on_click((_, cx) => {
              this.hidden.delete(x.id);
              run("terminal.open", { terminal: x.id, mod: "customize" });
              cx.notify();
            })
            .child(div().flex_none().size(px(8)).rounded(px(4)).bg(x.state === "live" ? t.tones.working.tone : t.tones.idle.tone))
            .child(div().flex_1().min_w(0).truncate().child(x.argv?.[1] ?? x.name))
            .child(div().flex_none().text_size(px(size.small)).text_color(tok.muted).child(x.state === "live" ? "working" : ago(x.startedAtMs ?? x.createdAtMs)))
            .child(Mark.new(`customize-earlier-${x.id}`)),
        );
      }
      col.child(list);
    }
    const home = String(app().home ?? "").replace(/^\/(Users|home)\/[^/]+/, "~");
    col.child(div().pt(px(8)).text_size(px(size.small)).text_color(tok.muted).line_height(1.5).child(`It works in ${home}. Nothing under shipped/ is edited; deleting your copy of a file brings the shipped one back, and cmd-escape always returns to the shipped layout.`));
    return page.child(col);
  }
}
