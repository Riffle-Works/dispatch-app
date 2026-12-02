// The run view: one agent's run, as a readable log instead of its terminal.
// Opened by `run.open`, by clicking a session an agent run holds, or a run on
// a task's page. What the agent said is text; each tool call is one plain
// step line that opens to show its input and output; what waits on you
// (an approval, a question) sits at the end with its answers as buttons; the
// run's own lines (review, verify, landing) are quiet notes. At the end, the
// run's changes, file by file. It follows the run live and stays at the end
// unless you scroll up. "Show the raw terminal" opens the agent's terminal.
// The box at the bottom talks to the run's agent (`run.message`); your
// lines show in the log as "You", marked sending until the agent has them.

import { View, div, list } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { task, tasks, overseer, runLog, core, args, theme, px, run, call, Mark } from "dispatch";
import { button, note, needs, sentence, clock, viewControls, refusal } from "./ui.js";
import { localRuns, teammates } from "./source.js";

// States after which the run takes no more messages (the core refuses them).
const ENDED = ["landed", "merged", "closed", "failed", "stopped", "canceled", "dropped"];

// States in which the agent is still at it.
const LIVE = ["starting", "working", "checking", "reviewing", "fixing"];

// What each phase of a run is called where it begins.
const PHASES = { work: "Working on the task", review: "Review", fix: "Fixing what review found", answer: "Resumed with your answers" };

// The longest line text runs, in points.
const MEASURE = 640;

export default class RunView extends View {
  init(_props, cx) {
    this.cx = cx;
    this.open = new Set(); // keys of steps and files shown opened
    this.diffs = {}; // run id → {state: "reading" | "none" | "ready" | "error", files, error}
    this.focused = false;
    this.sendError = null;
    this.msg = InputState.new({ placeholder: "Message the agent" });
    this.msg.on("submit", (_, cx) => this.send(cx));
    this.msg.on("focus", (_, cx) => {
      this.focused = true;
      cx.notify();
    });
    this.msg.on("blur", (_, cx) => {
      this.focused = false;
      cx.notify();
    });
    this.replyTo = null;
    this.toThem = false; // the box to a teammate's agent is open
    this.themSaid = null;
    this.them = InputState.new({ placeholder: "Write to their agent, then Enter" });
    this.them.on("submit", (_, cx) => this.sendThem(cx));
    this.reply = InputState.new({ placeholder: "Your answer, then Enter" });
    this.reply.on("submit", (_, cx) => {
      const body = this.reply.value().trim();
      if (!body || !this.replyTo) return;
      run("overseer.answer", { item: this.replyTo.item, choice: "reply", body });
      this.reply.set_value("");
      this.replyTo = null;
      cx.notify();
    });
  }

  // Reads the run's diff (`run.diff`), again whenever the run's state moves.
  readDiff(id, state) {
    const key = `${id}:${state}`;
    const had = this.diffs[id];
    if (had && had.key === key) return;
    this.diffs[id] = { key, state: had?.files ? "ready" : "reading", files: had?.files ?? [], truncated: had?.truncated };
    this.cx.spawn(async (cx) => {
      try {
        const answer = await call("run.diff", { run: id });
        this.diffs[id] = { key, state: "ready", files: answer.files ?? [], truncated: !!answer.truncated };
      } catch (e) {
        this.diffs[id] = { key, state: "error", files: [], error: String(e) };
      }
      cx.notify();
    });
  }

  // Sends what the box holds to the run's agent.
  send(cx) {
    const text = this.msg.value().trim();
    const id = args("run").run;
    if (!text || !id) return;
    this.msg.set_value("");
    this.cx.spawn(async (cx) => {
      try {
        await call("run.message", { run: id, text });
        this.sendError = null;
      } catch (e) {
        this.sendError = `Not sent: ${e}`;
        this.msg.set_value(text);
      }
      cx.notify();
    });
    cx.notify();
  }

  // Starts a new run on the same task, and shows it.
  again(r, cx) {
    this.cx.spawn(async (cx) => {
      try {
        const started = await call("run.start", { project: r.project, task: r.task, agent: r.agent });
        if (started?.id) run("run.open", { run: started.id });
        this.sendError = null;
      } catch (e) {
        this.sendError = `No new run: ${e}`;
      }
      cx.notify();
    });
  }

  toggle(key, cx) {
    if (this.open.has(key)) this.open.delete(key);
    else this.open.add(key);
    cx.notify();
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const mono = t.fonts.mono;
    const root = v_flex().size_full().min_h(0).bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    const at = args("run");
    if (!at.run) return root.child(note("Open a run from a session or a task to follow its agent here."));
    if (core().state !== "connected") return root.child(note("The run appears once a core is connected."));
    const r = localRuns().find((x) => x.id === at.run);
    if (!r) {
      const s = teammates().find((x) => x.run === at.run);
      if (s) return this.theirs(s, root, t);
      return root.child(note("This run is not on this core, and no teammate's session holds it."));
    }
    const log = runLog(r.id).entries;
    const live = LIVE.includes(r.state);
    this.readDiff(r.id, r.state);
    const about = task(r.project, r.task);
    const tone = t.tones[t.status[r.state] ?? "idle"];

    // --- The header: what the run is for, who runs it, how it stands.
    const facts = h_flex().gap(px(12)).items_center().text_size(px(size.small)).text_color(tok.muted).min_w(0);
    facts.child(div().flex_none().child(r.agent));
    if (r.model) facts.child(div().flex_none().font_family(mono).child(r.model));
    if (r.pr?.number) facts.child(div().flex_none().child(`pull request #${r.pr.number}`));
    facts.child(div().flex_none().child(`${duration((live ? Date.now() : r.updatedAtMs) - r.createdAtMs)} ${live ? "running" : "in all"}`));
    if (r.tokens) facts.child(div().flex_none().font_family(mono).child(`${compact(r.tokens)} tokens`));
    facts.child(div().flex_none().font_family(mono).child(`$${(r.costUsd ?? 0).toFixed(2)}`));
    facts.child(div().flex_none().font_family(mono).child(r.id));
    facts.child(div().flex_1());
    if (at.terminal) facts.child(button("run-terminal", "Show the raw terminal", () => run("terminal.open", { terminal: at.terminal }), { small: true }));
    root.child(
      v_flex()
        .flex_none()
        .gap(px(4))
        .px(px(16))
        .py(px(12))
        .border_b_1()
        .border_color(tok.hairline)
        .child(
          h_flex()
            .gap(px(12))
            .items_center()
            .child(div().id("run-back").flex_none().cursor_pointer().text_size(px(size.small)).text_color(tok.accentInk).hover((el) => el.text_color(tok.text)).on_click(() => run("panel.back")).child("Back"))
            .child(div().flex_1().min_w(0).truncate().text_size(px(size.title)).font_weight(600).child(about?.fields?.title ?? r.task))
            .child(
              h_flex()
                .flex_none()
                .gap(px(6))
                .items_center()
                .child(div().size(px(8)).rounded(px(4)).bg(tone.tone))
                .child(div().text_size(px(size.small)).text_color(tone.ink).child(r.state)),
            )
            .child(viewControls("run-")),
        )
        .child(facts),
    );

    // --- The log, as rows, then the changes. It follows its end.
    const rows = log === null ? [] : this.rows(log, r);
    const diff = this.diffs[r.id];
    if (log !== null && !live) rows.push(...this.diffRows(diff));
    const body = v_flex().flex_1().min_h(0).relative();
    if (log === null) {
      body.child(note("Reading the run's log…"));
    } else if (!rows.length) {
      body.child(note("Nothing in the log yet. The agent's words and steps appear here as it works."));
    } else {
      body.child(
        list("run-log", rows.length, (i) => rows[i].key, (i) => this.row(rows[i], t))
          .size_full()
          .with_follow_mode("tail")
          // The rows are drawn lazily, so the list also says them in words,
          // for assistive tools and for `dispatch-app tree`.
          .accessibility_label(rows.map(spoken).filter(Boolean).join("\n"))
          .on_item_click((key, cx) => {
            const row = rows.find((x) => x.key === key);
            if (row && row.opens) this.toggle(row.opens, cx);
          }),
      );
    }
    root.child(body);

    // --- What waits on you from this run, with its answers.
    const waiting = overseer().items.filter((it) => it.run === r.id);
    if (waiting.length) {
      const box = v_flex().flex_none().gap(px(8)).px(px(16)).py(px(12)).border_t_1().border_color(tok.hairline);
      for (const it of waiting) box.child(this.flag(it, t));
      if (this.replyTo) {
        box.child(
          div()
            .px(px(12))
            .py(px(6))
            .rounded(px(t.radius.control))
            .border_1()
            .border_color(tok.focus)
            .bg(tok.base)
            .child(Input.new(this.reply)),
        );
      }
      root.child(box);
    }

    // --- The box: talk to the run's agent.
    root.child(this.composer(r, t));
    return root;
  }

  // A teammate's run, read-only: their core runs it, so there is no merge,
  // approval or stopping here. Its log comes through the shared project
  // (`runLog`); its state, client and owner from their session. Message
  // writes to their agent (`message.send` to the session's address).
  theirs(s, root, t) {
    const tok = t.tokens;
    const size = t.text;
    const who = s.who ?? "A teammate";
    const title = tasks().find((x) => x.id === s.task)?.fields?.title ?? s.label ?? s.run;
    const tone = t.tones[t.status[s.state ?? "idle"] ?? "idle"];
    const live = !["ended", "done"].includes(s.state);
    root.child(
      v_flex()
        .flex_none()
        .gap(px(4))
        .px(px(16))
        .py(px(12))
        .border_b_1()
        .border_color(tok.hairline)
        .child(
          h_flex()
            .gap(px(12))
            .items_center()
            .child(div().id("run-back").flex_none().cursor_pointer().text_size(px(size.small)).text_color(tok.accentInk).hover((el) => el.text_color(tok.text)).on_click(() => run("panel.back")).child("Back"))
            .child(div().flex_1().min_w(0).truncate().text_size(px(size.title)).font_weight(600).child(title))
            .child(
              h_flex()
                .flex_none()
                .gap(px(6))
                .items_center()
                .child(div().size(px(8)).rounded(px(4)).bg(tone.tone))
                .child(div().text_size(px(size.small)).text_color(tone.ink).child(s.state ?? "no status")),
            )
            .child(viewControls("run-")),
        )
        .child(
          h_flex()
            .gap(px(12))
            .text_size(px(size.small))
            .text_color(tok.muted)
            .child(div().font_weight(500).text_color(tok.textSoft).child(`${who}'s run`))
            .children(s.client ? [div().font_family(t.fonts.mono).child(s.client)] : [])
            .children(s.startedAtMs ? [div().child(`${duration((s.endedAtMs ?? Date.now()) - s.startedAtMs)} ${live ? "running" : "in all"}`)] : []),
        ),
    );
    const log = runLog(s.run).entries;
    const rows = log === null ? [] : this.rows(log, { id: s.run, state: live ? "working" : "done" });
    const body = v_flex().flex_1().min_h(0).relative();
    if (log === null) body.child(note(`Reading ${who}'s log…`));
    else if (!rows.length) body.child(note("Nothing in the log yet. Their agent's words and steps appear here as it works."));
    else {
      body.child(
        list("run-log", rows.length, (i) => rows[i].key, (i) => this.row(rows[i], t))
          .size_full()
          .with_follow_mode("tail")
          .accessibility_label(rows.map(spoken).filter(Boolean).join("\n"))
          .on_item_click((key, cx) => {
            const row = rows.find((x) => x.key === key);
            if (row && row.opens) this.toggle(row.opens, cx);
          }),
      );
    }
    root.child(body);
    const foot = v_flex().flex_none().gap(px(8)).px(px(16)).pt(px(8)).pb(px(12)).border_t_1().border_color(tok.hairline);
    foot.child(
      h_flex()
        .gap(px(12))
        .items_center()
        .child(div().flex_1().text_size(px(size.small)).text_color(tok.muted).child(`${who}'s core runs this agent: you can read along and write to it, not approve, merge or stop it.`))
        .children(live && s.address ? [button("run-their-message", this.toThem ? "Cancel" : "Message", (_, cx) => ((this.toThem = !this.toThem), cx.notify()), { small: true })] : []),
    );
    if (this.toThem && live && s.address) {
      this.theirAddress = s.address;
      this.theirName = who;
      foot.child(
        div()
          .id("run-box")
          .relative()
          .px(px(12))
          .py(px(10))
          .rounded(px(8))
          .border_1()
          .border_color(tok.hairlineStrong)
          .bg(tok.raised)
          .child(Input.new(this.them))
          .child(Mark.new("run-box")),
      );
    }
    if (this.themSaid) foot.child(div().text_size(px(size.small)).text_color(this.themSaid.ok ? t.tones.done.ink : t.tones.failure.ink).child(this.themSaid.text));
    return root.child(foot);
  }

  // Sends what the teammate box holds to their agent.
  sendThem(cx) {
    const text = this.them.value().trim();
    const to = this.theirAddress;
    if (!text || !to) return;
    this.cx.spawn(async (cx) => {
      try {
        await call("message.send", { to: [to], body: text });
        this.them.set_value("");
        this.toThem = false;
        this.themSaid = { ok: true, text: `Sent to ${this.theirName}'s agent.` };
      } catch (e) {
        this.themSaid = { ok: false, text: `Not sent: ${refusal(e)}` };
      }
      cx.notify();
    });
    cx.notify();
  }

  // The message box, in the Overseer's style. An ended run offers a new
  // one instead; a core without `run.message` shows no box.
  composer(r, t) {
    const tok = t.tokens;
    const foot = v_flex().flex_none().gap(px(8)).px(px(16)).pt(px(8)).pb(px(12)).border_t_1().border_color(tok.hairline);
    const quiet = (s) => div().text_size(px(t.text.small)).text_color(tok.muted).child(s);
    if (ENDED.includes(r.state)) {
      foot.child(
        h_flex()
          .h(px(28))
          .gap(px(12))
          .items_center()
          .child(div().flex_1().text_color(tok.muted).child("This run has ended. Start a new run on the same task to keep going."))
          .child(button("run-again", "Start a new run", (_, cx) => this.again(r, cx), { primary: true })),
      );
    } else {
      foot.child(quiet("Enter sends to this run's agent"));
      foot.child(
        div()
          .id("run-box")
          .relative()
          .px(px(12))
          .py(px(10))
          .rounded(px(8))
          .border_1()
          .border_color(this.focused ? tok.focus : tok.hairlineStrong)
          .bg(tok.raised)
          .child(Input.new(this.msg))
          .child(Mark.new("run-box")),
      );
    }
    if (this.sendError) foot.child(div().text_size(px(t.text.small)).text_color(t.tones.failure.ink).child(this.sendError));
    return foot;
  }

  // The log as rows: words, steps (a tool call with the error that answered
  // it, if one did), notes, and a divider where a new phase begins.
  rows(log, r) {
    const out = [];
    let phase = null;
    for (let i = 0; i < log.length; i++) {
      const e = log[i];
      if (e.kind === "usage") continue;
      if (e.phase && e.phase !== phase) {
        if (phase !== null || e.phase !== "work") out.push({ key: `phase-${e.n}`, kind: "phase", text: PHASES[e.phase] ?? e.phase });
        phase = e.phase;
      }
      // The agent's closing words repeat what it said; shown once, as words.
      if (e.kind === "result" && log.some((y) => y.kind === "assistant" && y.phase === e.phase && y.n < e.n)) continue;
      if (e.kind === "person") {
        // `sending <id>: <text>`, then `delivered <id>` once the agent has it.
        const sending = /^sending (\S+): ([\s\S]*)$/.exec(e.text);
        if (sending) {
          const delivered = log.some((y) => y.kind === "person" && y.text === `delivered ${sending[1]}`);
          out.push({ key: `you-${e.n}-${delivered}`, kind: "you", text: sending[2], entry: e, mark: delivered ? "delivered" : "sending" });
        } else if (!/^delivered \S+$/.test(e.text)) {
          out.push({ key: `you-${e.n}`, kind: "you", text: e.text, entry: e, mark: "sent" });
        }
      } else if (e.kind === "assistant") {
        // A reviewer's findings come as JSON for the runner, which says them
        // in its own note; the person reads the words around them.
        const text = e.phase === "review" ? e.text.replace(/```(?:json)?\s*\{\s*"findings"[\s\S]*?```/g, "").trim() : e.text;
        if (text && !(e.phase === "review" && /^\{\s*"findings"/.test(text))) out.push({ key: `say-${e.n}`, kind: "say", text, at: e.atMs });
      } else if (e.kind === "tool") {
        const next = log[i + 1];
        const failed = next && next.kind === "error" ? next : null;
        if (failed) i++;
        const key = `step-${e.n}`;
        const text = here(e.text, r);
        out.push({ key: this.open.has(key) ? `${key}-open` : key, opens: key, kind: "step", entry: e, text, failed, isOpen: this.open.has(key) });
      } else {
        const text = noteText(here(e.text, r).replace(/ \((m|g)-[0-9a-f]+\)/g, ""));
        if (text) out.push({ key: `note-${e.n}`, kind: "note", entry: e, text });
      }
    }
    if (LIVE.includes(r.state) && out.length) out.push({ key: `working-${log.length}`, kind: "working" });
    return out;
  }

  // The changes, as rows: a heading, then each file, opened to its hunks.
  diffRows(diff) {
    const out = [{ key: "diff-head", kind: "diffHead", diff }];
    if (!diff || diff.state !== "ready") return out;
    // A short diff opens by itself; a click flips a file from how it started.
    const lines = diff.files.reduce((n, f) => n + (f.additions ?? 0) + (f.deletions ?? 0), 0);
    const opened = lines <= 60;
    for (const f of diff.files) {
      const key = `file-${f.path}`;
      const isOpen = this.open.has(key) !== opened;
      out.push({ key: isOpen ? `${key}-open` : key, opens: key, kind: "file", file: f, isOpen });
    }
    return out;
  }

  // One row, by kind.
  row(x, t) {
    const tok = t.tokens;
    const size = t.text;
    const mono = t.fonts.mono;
    const pad = (el) => div().px(px(16)).child(el);
    switch (x.kind) {
      case "phase":
        return div()
          .px(px(16))
          .pt(px(16))
          .pb(px(4))
          .child(
            h_flex()
              .gap(px(8))
              .items_center()
              .text_size(px(size.small))
              .text_color(tok.muted)
              .child(div().flex_none().font_weight(600).text_color(tok.textSoft).child(x.text))
              .child(div().flex_1().h(px(1)).bg(tok.hairline)),
          );
      case "say":
        return pad(v_flex().py(px(6)).max_w(px(MEASURE)).gap(px(8)).children(prose(x.text, t)));
      case "you": {
        const e = x.entry;
        const mark = x.mark;
        return pad(
          v_flex()
            .mt(px(6))
            .mb(px(6))
            .pl(px(12))
            .border_l(px(2))
            .border_color(tok.hairlineStrong)
            .child(
              h_flex()
                .gap(px(8))
                .font_family(mono)
                .text_size(px(size.small))
                .text_color(tok.muted)
                .child(div().text_color(tok.textSoft).child("You"))
                .child(div().child(clock(e.atMs)))
                .child(div().child(mark)),
            )
            .child(div().max_w(px(MEASURE)).line_height(1.5).child(x.text)),
        );
      }
      case "step": {
        const e = x.entry;
        const failed = !!x.failed;
        const line = h_flex()
          .h(px(28))
          .gap(px(8))
          .items_center()
          .cursor_pointer()
          .child(div().w(px(12)).flex_none().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(x.isOpen ? "–" : "+"))
          .child(div().flex_1().min_w(0).truncate().text_color(tok.textSoft).child(stepLine(x.text, failed)))
          .children(failed ? [h_flex().flex_none().gap(px(6)).items_center().child(div().size(px(8)).rounded(px(4)).bg(t.tones.failure.tone)).child(div().text_size(px(size.small)).text_color(t.tones.failure.ink).child("Failed"))] : [])
          .child(div().flex_none().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(clock(e.atMs)));
        const step = v_flex().px(px(16)).hover((el) => el.bg(tok.raised)).child(line.relative().child(Mark.new(`run-${x.opens}`)));
        if (x.isOpen) {
          step.child(
            v_flex()
              .mb(px(8))
              .ml(px(20))
              .p(px(8))
              .gap(px(4))
              .rounded(px(t.radius.control))
              .bg(tok.base)
              .border_1()
              .border_color(tok.hairline)
              .font_family(mono)
              .text_size(px(size.small))
              .child(div().text_color(tok.muted).child("Input"))
              .child(div().text_color(tok.text).child(e.text))
              .children(failed ? [div().pt(px(4)).text_color(tok.muted).child("Output"), div().text_color(t.tones.failure.ink).child(x.failed.text)] : []),
          );
        }
        return step;
      }
      case "note": {
        const e = x.entry;
        const tone = noteTone(e.kind);
        return pad(
          h_flex()
            .py(px(4))
            .gap(px(8))
            .items_start()
            .text_size(px(size.small))
            .child(div().flex_none().mt(px(5)).size(px(6)).rounded(px(3)).bg(tone ? t.tones[tone].tone : tok.hairlineStrong))
            .child(div().flex_none().w(px(64)).text_color(tone ? t.tones[tone].ink : tok.muted).child(noteLabel(e.kind)))
            .child(div().flex_1().min_w(0).text_color(tok.textSoft).child(x.text))
            .child(div().flex_none().font_family(mono).text_color(tok.muted).child(clock(e.atMs))),
        );
      }
      case "working":
        return pad(
          h_flex()
            .py(px(8))
            .gap(px(8))
            .items_center()
            .text_size(px(size.small))
            .text_color(t.tones.working.ink)
            .child(div().size(px(8)).rounded(px(4)).bg(t.tones.working.tone))
            .child("Working…"),
        );
      case "diffHead": {
        const d = x.diff;
        const files = d?.files ?? [];
        const added = files.reduce((n, f) => n + (f.additions ?? 0), 0);
        const removed = files.reduce((n, f) => n + (f.deletions ?? 0), 0);
        const head = h_flex()
          .mt(px(16))
          .pb(px(4))
          .gap(px(8))
          .items_center()
          .border_b_1()
          .border_color(tok.hairline)
          .child(div().font_weight(600).child("Changes"));
        if (d?.state === "ready") {
          head.child(div().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(`${files.length} file${files.length === 1 ? "" : "s"}`));
          head.child(div().font_family(mono).text_size(px(size.small)).text_color(t.tones.done.ink).child(`+${added}`));
          head.child(div().font_family(mono).text_size(px(size.small)).text_color(t.tones.failure.ink).child(`−${removed}`));
        }
        const said = !d || d.state === "reading"
          ? "Reading the changes…"
          : d.state === "error"
            ? `The changes could not be read: ${d.error}`
            : !files.length
              ? "This run changed no files."
              : d.truncated
                ? "The diff is long; only its start is shown."
                : null;
        return v_flex()
          .px(px(16))
          .pb(px(8))
          .child(head)
          .children(said ? [div().pt(px(8)).text_size(px(size.small)).text_color(tok.muted).child(said)] : []);
      }
      case "file": {
        const f = x.file;
        const line = h_flex()
          .h(px(28))
          .gap(px(8))
          .items_center()
          .cursor_pointer()
          .child(div().w(px(12)).flex_none().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(x.isOpen ? "–" : "+"))
          .child(div().flex_1().min_w(0).truncate().font_family(mono).text_size(px(size.small)).child(f.path))
          .children(f.status && f.status !== "modified" ? [div().flex_none().text_size(px(size.small)).text_color(tok.muted).child(f.oldPath ? `${f.status} from ${f.oldPath}` : f.status)] : [])
          .child(div().flex_none().font_family(mono).text_size(px(size.small)).text_color(t.tones.done.ink).child(`+${f.additions ?? 0}`))
          .child(div().flex_none().font_family(mono).text_size(px(size.small)).text_color(t.tones.failure.ink).child(`−${f.deletions ?? 0}`));
        const file = v_flex().px(px(16)).border_b_1().border_color(tok.hairline).hover((el) => el.bg(tok.raised)).child(line.relative().child(Mark.new(`run-${x.opens}`)));
        if (x.isOpen) file.child(f.binary ? div().mb(px(8)).ml(px(20)).text_size(px(size.small)).text_color(tok.muted).child("A binary file; no lines to show.") : hunks(f.hunks ?? [], t));
        return file;
      }
      default:
        return div();
    }
  }

  // One thing this run waits on you for, with its answers.
  flag(it, t) {
    const tok = t.tokens;
    const what = needs(it).says;
    const label =
      it.gateType === "tool-approval" ? "Tool approval" : { question: "Question", review: "Ready to merge", failed: "Run failed" }[it.kind] ?? "Needs you";
    const buttons = h_flex().gap(px(8)).flex_wrap();
    it.choices.forEach((choice, i) =>
      buttons.child(
        button(`run-answer-${it.item}-${choice}`, sentence(choice), (_, cx) => {
          if (choice === "reply") {
            this.replyTo = it;
            cx.notify();
          } else {
            run("overseer.answer", { item: it.item, choice });
          }
        }, { primary: i === 0 }),
      ),
    );
    return h_flex()
      .id(`run-item-${it.item}`)
      .rounded(px(t.radius.control))
      .overflow_hidden()
      .border_1()
      .border_color(t.tones.signal.line)
      .bg(tok.raised)
      .child(div().w(px(4)).flex_none().bg(t.tones.signal.tone))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(px(8))
          .px(px(12))
          .py(px(8))
          .child(div().text_size(px(t.text.small)).font_weight(500).text_color(t.tones.signal.ink).child(label))
          .child(div().max_w(px(MEASURE)).font_weight(500).child(what))
          .child(buttons),
      );
  }

}

// A tool call as one plain step: "Read src/forecast.py", "Ran: pytest".
// The core logs a call as its tool's name and the input's gist.
function stepLine(text, failed) {
  const codex = /^\$ (.*) \(exit (-?\d+|null)\)$/.exec(text);
  if (codex) return `Ran: ${codex[1]}. ${codex[2] === "0" ? "Passed" : `Exit ${codex[2]}`}`;
  const [, name = text, rest = ""] = /^(\S+)\s*(.*)$/.exec(text) ?? [];
  const what = rest.trim();
  const verbs = {
    Read: "Read",
    Edit: "Edited",
    MultiEdit: "Edited",
    Write: "Wrote",
    NotebookEdit: "Edited",
    edit: "Edited",
    Grep: "Searched for",
    Glob: "Looked for",
    LS: "Listed",
    WebFetch: "Fetched",
    WebSearch: "Searched the web for",
    TodoWrite: "Updated its plan",
    Task: "Asked a helper:",
  };
  if (name === "Bash") return `Ran: ${what}${failed ? "" : ""}`;
  if (verbs[name]) return name === "TodoWrite" ? verbs[name] : `${verbs[name]} ${what}`;
  const tool = name.replace(/^mcp__([^_]+)__/, "$1 ");
  return `Used ${tool}${what ? `: ${what}` : ""}`;
}

// A log line with the run's worktree left out of its paths, which then
// read as the project's own (`src/forecast.py`).
function here(text, r) {
  const root = r.worktree?.path;
  if (!root) return text;
  const bare = root.replace(/^\/private/, "");
  return String(text).split(`/private${bare}/`).join("").split(`${bare}/`).join("");
}

// A row in words: `Said: …`, `Step: Ran: …`, `Note: …`.
function spoken(x) {
  switch (x.kind) {
    case "say":
      return `Said: ${x.text}`;
    case "you":
      return `You: ${x.text}`;
    case "step":
      return `Step: ${stepLine(x.text, !!x.failed)}${x.failed ? " (failed)" : ""}`;
    case "note":
      return `${noteLabel(x.entry.kind)}: ${x.text}`;
    case "phase":
      return `Phase: ${x.text}`;
    case "file":
      return `Changed: ${x.file.path}`;
    default:
      return null;
  }
}

// A note of the run's own in a person's words, or null to leave it out.
// The runner writes these for its log; the common ones read better short.
function noteText(text) {
  const t = String(text);
  let m;
  if (/^Claude Code started|^Codex started/.test(t)) return null;
  if ((m = /^dispatched \S+ to (\S+) on (\S+)$/.exec(t))) return `Started ${m[1]} on the branch ${m[2]}`;
  if ((m = /^asked a person: The agent asks to use Bash: (.*)$/s.exec(t))) return `Asked to run ${m[1]}`;
  if ((m = /^asked a person: The agent asks to use (\S+): (.*)$/s.exec(t))) return `Asked to use ${m[1]}: ${m[2]}`;
  if ((m = /^(\S+): a person answered (\S+)$/.exec(t))) return `You answered ${m[2].replace(/-/g, " ")} (${m[1]})`;
  if ((m = /^review round (\d+): 0 finding\(s\), 0 blocking$/.exec(t))) return "Review found nothing to fix";
  if ((m = /^review round (\d+): (\d+) finding\(s\), (\d+) blocking$/.exec(t))) return `Review found ${m[2]}, ${m[3]} of them blocking`;
  if ((m = /^landed ([0-9a-f]{7})[0-9a-f]* on (\S+)$/.exec(t))) return `Landed ${m[1]} on ${m[2]}`;
  if (/^task closed; worktree removed$/.test(t)) return "Done: the task is closed and its worktree removed";
  return t;
}

// What a note is called, and its tone (null for a quiet note).
function noteLabel(kind) {
  return { system: "Run", result: "Finished", approval: "Approval", error: "Error", review: "Review", verify: "Verify", merge: "Landing" }[kind] ?? kind;
}
function noteTone(kind) {
  return { error: "failure", review: "working", verify: "working", merge: "done" }[kind] ?? null;
}

// Agent text as readable blocks: paragraphs, headings and fenced code. Not
// full Markdown, which gpui-shell does not draw; enough to read.
function prose(text, t) {
  const tok = t.tokens;
  const out = [];
  const blocks = String(text).split(/```/);
  blocks.forEach((block, i) => {
    if (i % 2 === 1) {
      const code = block.replace(/^[^\n]*\n/, "").replace(/\n$/, "");
      out.push(div().p(px(8)).rounded(px(t.radius.control)).bg(tok.base).border_1().border_color(tok.hairline).font_family(t.fonts.mono).text_size(px(t.text.small)).child(code));
      return;
    }
    for (const para of block.split(/\n{2,}/)) {
      const p = para.trim();
      if (!p) continue;
      const heading = /^#{1,6}\s+(.*)$/.exec(p);
      if (heading) out.push(div().font_weight(600).child(heading[1]));
      else out.push(div().line_height(1.5).child(p));
    }
  });
  return out;
}

// A file's hunks: each header, then its lines, added and removed lines in
// their tones.
function hunks(list, t) {
  const tok = t.tokens;
  const box = v_flex().mb(px(8)).ml(px(20)).py(px(4)).rounded(px(t.radius.control)).bg(tok.base).border_1().border_color(tok.hairline).font_family(t.fonts.mono).text_size(px(t.text.small)).overflow_hidden();
  for (const h of list) {
    box.child(div().px(px(8)).pt(px(4)).text_color(tok.muted).child(h.header ?? ""));
    for (const line of h.lines ?? []) {
      const add = line.kind === "add";
      const del = line.kind === "remove";
      box.child(
        div()
          .px(px(8))
          .bg(add ? t.tones.done.soft : del ? t.tones.failure.soft : tok.base)
          .text_color(add ? t.tones.done.ink : del ? t.tones.failure.ink : tok.textSoft)
          .child(`${add ? "+" : del ? "−" : " "} ${line.text ?? ""}`),
      );
    }
  }
  return box;
}

// A length of time in words: `45s`, `12m`, `1h 4m`.
function duration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

// A count in few characters: `950`, `48k`, `1.2M`.
function compact(n) {
  if (n < 1000) return String(n);
  if (n < 1e6) return `${Math.round(n / 1000)}k`;
  return `${(n / 1e6).toFixed(1)}M`;
}
