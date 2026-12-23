// The shipped mods' shared pieces: chips, buttons, status marks, notes,
// times, and the words that turn the core's id-only lines into sentences a
// person reads. The app copies this file into every shipped mod as
// `ui.js` (mods import only files inside their own folder), so
// `import { chip } from "./ui.js"` works in each. To use it in a mod of your
// own, copy `shipped/lib/ui.js` into its folder.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Input, InputState } from "gpui-base";
import { tasks, theme, settings, core, app, px, run, call, Mark } from "dispatch";

// A chip: an answer, a starting question, a filter. Square-ish corners and
// a hairline edge, as the old window drew them; `primary` fills it with the
// accent, `small` makes it 24 points high.
export function chip(id, label, onClick, opts = {}) {
  const t = theme();
  const tok = t.tokens;
  const primary = !!opts.primary;
  const h = opts.small ? 24 : 28;
  return div()
    .id(id)
    .relative()
    .flex_none()
    .flex()
    .items_center()
    .h(px(h))
    .px(px(opts.small ? 8 : 10))
    .rounded(px(t.radius.chip ?? 5))
    .text_size(px(opts.small ? t.text.small : t.text.body))
    .cursor_pointer()
    .border_1()
    .border_color(primary ? tok.accent : tok.hairlineStrong)
    .bg(primary ? tok.accent : tok.panel)
    .text_color(primary ? tok.onAccent : tok.text)
    .hover((el) => (primary ? el.opacity(0.9) : el.bg(tok.raised)))
    .on_click(onClick)
    .child(label)
    .child(Mark.new(id));
}

// An icon from the shipped set (`icons/<name>.svg` beside the mod), drawn in
// `color` (a token's value) or the text colour around it.
export function icon(name, size = 16, color = null) {
  const el = svg(`icons/${name}.svg`).flex_none().size(px(size));
  return color ? el.text_color(color) : el;
}

// A button with square-ish corners, for actions in a header or a form.
export function button(id, label, onClick, opts = {}) {
  const t = theme();
  const tok = t.tokens;
  const primary = !!opts.primary;
  return div()
    .id(id)
    .relative()
    .flex_none()
    .flex()
    .items_center()
    .h(px(opts.small ? 24 : 28))
    .px(px(opts.small ? 8 : 12))
    .rounded(px(t.radius.control))
    .text_size(px(opts.small ? t.text.small : t.text.body))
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

// A quiet text control: Back, Close, Mark all read.
export function link(id, label, onClick, opts = {}) {
  const t = theme();
  const tok = t.tokens;
  return div()
    .id(id)
    .relative()
    .flex_none()
    .flex()
    .items_center()
    .h(px(24))
    .px(px(6))
    .rounded(px(t.radius.control))
    .text_size(px(opts.size ?? t.text.small))
    .text_color(opts.accent ? tok.accentInk : tok.textSoft)
    .cursor_pointer()
    .hover((el) => el.bg(tok.raised).text_color(tok.text))
    .on_click(onClick)
    .child(label)
    .child(Mark.new(id));
}

// A status mark: a dot in a tone.
export function dot(tone, size = 8) {
  const t = theme();
  const colour = tone === "none" ? t.tokens.hairlineStrong : t.tones[tone]?.tone ?? t.tones.idle.tone;
  return div().flex_none().size(px(size)).rounded(px(size / 2)).bg(colour);
}

// A status word with its dot, in the tone the theme gives the word.
export function status(word, opts = {}) {
  const t = theme();
  const tone = opts.tone ?? t.status[word] ?? "idle";
  return h_flex()
    .flex_none()
    .gap(px(6))
    .items_center()
    .child(dot(tone))
    .child(div().text_size(px(t.text.small)).text_color(t.tones[tone].ink).child(opts.label ?? word));
}

// A muted line: an empty state, or what to do next.
export function note(text) {
  const t = theme();
  return div().px(px(16)).py(px(12)).line_height(1.45).text_color(t.tokens.muted).child(text);
}

// A choice as a button reads it: `approve-session` is "Approve session".
export function sentence(choice) {
  const s = String(choice).replace(/[-_]/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const two = (n) => String(n).padStart(2, "0");

// A time of day, `14:05`, or nothing.
export function clock(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}

// A moment as `2026-11-12 14:05`, or nothing.
export function when(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

// How long ago, in few words: `just now`, `5m ago`, `3h ago`, `81d ago`.
export function ago(ms) {
  if (!ms) return "";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

// A task's title by its id, or null.
export function titleOf(id) {
  if (!id) return null;
  return tasks().find((x) => x.id === id)?.fields?.title ?? null;
}

// What a waiting item asks, in a person's words. `title` is the task it is
// about (or null), `says` the sentence, `open` the command that shows it.
export function needs(it) {
  const title = titleOf(it.task);
  const asked = it.asked;
  let says;
  if (it.kind === "gate" && asked?.tool === "Bash") says = `Needs your approval to run ${asked.text}`;
  else if (it.kind === "gate" && asked?.tool) says = `Needs your approval to use ${asked.tool}: ${asked.text}`;
  else if (it.kind === "gate") says = asked?.text ? `Needs your approval: ${asked.text}` : "Needs your approval";
  else if (it.kind === "question") says = asked?.text ? `Asks: ${asked.text}` : "Asks you something";
  else if (it.kind === "review") says = "Is ready to merge";
  else if (it.kind === "failed") says = /gave up/.test(it.todo) ? "Gave up and needs you; retry it or let it go" : "Failed; retry it or let it go";
  else if (it.kind === "connection" && it.connection) says = connects(it.connection);
  else says = it.todo;
  return { title, says, open: openOf(it.run, it.project, it.task) };
}

// A teammate's agent that wants to reach one of yours: who, and every message
// it sent, quoted as theirs.
function connects(c) {
  const name = c.who?.trim() || "A teammate";
  const asks = c.from.startsWith("human:") ? `${name} wants to write to your agent` : `${name}'s agent wants to talk to yours`;
  const note = c.note ? [`From the Overseer: ${c.note}`] : [];
  return [`${asks}:`, ...c.messages.map((m) => `“${m}”`), ...note].join("\n");
}

// A flag line from the Overseer's log (the core keeps it in ids on purpose),
// in a person's words: matched to its waiting item when that is still there,
// else read from the line itself.
export function flagged(text, items) {
  const m = /^Run (\S+) on task (\S+) \(project (\S+)\) (.*)$/s.exec(String(text));
  if (!m) return { title: null, says: text, open: null };
  const [, run, task, project, rest] = m;
  const gate = /gate, (\S+?)\.\s/.exec(rest)?.[1];
  const item = (items ?? []).find((it) => (gate && it.item === gate) || (!gate && it.run === run && it.kind !== "gate"));
  if (item) return needs(item);
  const title = titleOf(task);
  let says = rest;
  if (/waits on you: a (\S+) gate/.test(rest)) says = "Asked for your approval (answered)";
  else if (/asks you something/.test(rest)) says = "Asked you something (answered)";
  else if (/is ready to merge/.test(rest)) says = "Was ready to merge";
  else if (/gave up/.test(rest)) says = "Gave up and needed you";
  else if (/failed/.test(rest)) says = "Failed";
  return { title, says, open: openOf(run, project, task) };
}

// The command that shows a run, else its task.
function openOf(run, project, task) {
  if (run && run.startsWith("r-")) return ["run.open", { run }];
  if (project && task) return ["task.open", { project, id: task }];
  return null;
}

// A string field read from JSON text that may be cut short (the core keeps a
// tool call's input and answer to a few hundred characters): the first
// `"key":"value"` after `after`, or null.
export function pick(text, key, after) {
  let s = String(text ?? "");
  if (after) {
    const at = s.indexOf(`"${after}"`);
    if (at < 0) return null;
    s = s.slice(at);
  }
  const m = new RegExp(`"${key}":"((?:[^"\\\\]|\\\\.)*)"`).exec(s);
  return m ? m[1].replace(/\\"/g, '"') : null;
}

// A tool the Overseer used, in a person's words: `{verb, title, after}`
// where `title` (a task's or milestone's name, or null) reads in bold after
// the verb. `input` and `output` are the call's JSON text, which may be cut
// short; they are read as JSON when they parse, else field by field.
export function step(name, inputText, outputText) {
  const tool = String(name).replace(/^mcp__[^_]+__/, "");
  const i = parse(inputText) ?? {};
  const o = parse(outputText) ?? {};
  const field = (key, after) => i[key] ?? pick(inputText, key, after);
  const taskTitle = (id) => titleOf(id) ?? id ?? null;
  switch (tool) {
    case "overseer_create_plan": {
      const n = Array.isArray(i.tasks) ? i.tasks.length : Number(/plan of (\d+) task/.exec(String(outputText))?.[1]) || null;
      const title = i.milestone?.title ?? pick(inputText, "title", "milestone");
      return { verb: "Planned", title, after: n ? `with ${n} task${n === 1 ? "" : "s"}` : "" };
    }
    case "overseer_create_task":
      return { verb: "Made the task", title: field("title") };
    case "overseer_edit_task":
      return { verb: "Edited", title: taskTitle(field("id") ?? field("task")) };
    case "overseer_dispatch":
      return { verb: "Sent an agent on", title: taskTitle(field("task") ?? field("id")) };
    case "overseer_message_run":
      return { verb: "Wrote to the agent on", title: taskTitle(o.task ?? field("task")) ?? field("run") };
    case "overseer_answer": {
      const choice = field("choice");
      return { verb: choice ? `Answered ${String(choice).replace(/-/g, " ")}` : "Answered", title: null };
    }
    case "overseer_attention":
      return { verb: "Checked what needs you", title: null };
    case "overseer_status":
      return { verb: "Looked at how the work stands", title: null };
    case "overseer_projects":
      return { verb: "Looked at the projects", title: null };
    case "overseer_files":
      return { verb: "Read the project's files", title: field("path") };
    case "overseer_cost":
      return { verb: "Checked the spend", title: null };
    case "overseer_actions":
      return { verb: "Looked at its queued actions", title: null };
    case "overseer_act":
      return { verb: "Carried out an action", title: null };
    case "overseer_collisions":
      return { verb: "Checked for agents in each other's way", title: null };
    case "overseer_grants":
      return { verb: "Looked at what it may do", title: null };
    case "overseer_reports":
      return { verb: "Read the agents' reports", title: null };
    case "overseer_stuck":
      return { verb: "Looked for stuck agents", title: null };
    case "overseer_send_as_person":
      return { verb: "Sent a message for you", title: null };
    default:
      return { verb: `Used ${tool.replace(/_/g, " ")}`, title: null };
  }
}

// A step line: the verb, then its title in bold, then what follows.
export function stepLine(s) {
  const t = theme();
  const out = h_flex().min_w(0).gap(px(4)).items_center().overflow_hidden();
  out.child(div().flex_none().child(s.verb));
  if (s.title) out.child(div().min_w(0).truncate().font_weight(500).text_color(t.tokens.text).child(s.title));
  if (s.after) out.child(div().flex_none().child(s.after));
  return out;
}

// JSON text read leniently: the value, or null.
export function parse(text) {
  try {
    return JSON.parse(text);
  } catch (_) {
    return null;
  }
}

// A column's heading: its name underlined, a count, and the fold marks on
// the right, as Coming in and Going out read in the old window.
export function head(title, n) {
  const t = theme();
  const tok = t.tokens;
  return h_flex()
    .flex_none()
    .h(px(30))
    .gap(px(8))
    .items_center()
    .child(div().font_weight(500).text_color(tok.textSoft).border_b_1().border_color(tok.hairlineStrong).child(title))
    .child(div().text_color(tok.muted).child(String(n)))
    .child(div().flex_1())
    .child(div().text_size(px(t.text.small)).text_color(tok.muted).child("›››"));
}

// A badge's count: amber for what needs you, the accent for unread words,
// a quiet number otherwise. Nothing when `n` is 0.
export function badge(n, tone) {
  const t = theme();
  const tok = t.tokens;
  if (!n) return div();
  const fill = tone === "accent" ? tok.accent : tone ? t.tones[tone].soft : tok.raised;
  const ink = tone === "accent" ? tok.onAccent : tone ? t.tones[tone].ink : tok.muted;
  return div()
    .flex_none()
    .min_w(px(16))
    .h(px(16))
    .px(px(4))
    .flex()
    .items_center()
    .justify_center()
    .rounded(px(8))
    .bg(fill)
    .text_color(ink)
    .text_size(px(11))
    .font_weight(600)
    .child(String(n));
}

// Raw text in mono on a recessed well, for the "expand" of a step or flag.
export function raw(text) {
  const t = theme();
  const tok = t.tokens;
  return v_flex()
    .mt(px(4))
    .p(px(8))
    .rounded(px(t.radius.control))
    .bg(tok.base)
    .border_1()
    .border_color(tok.hairline)
    .font_family(t.fonts.mono)
    .text_size(px(t.text.small))
    .text_color(tok.textSoft)
    .child(String(text));
}

// Expand (the whole window) or Collapse, and Close (back to the Overseer),
// for a view that opens in the middle. `prefix` keeps the ids apart.
export function viewControls(prefix = "") {
  const layout = settings().layout;
  // In a layout of the person's own the view may have a place of its own,
  // and in Customize the view has its place in that area.
  if ((layout !== "default" && layout !== "focus") || app().area === "customize") return div();
  const expanded = layout === "focus";
  return h_flex()
    .flex_none()
    .gap(px(2))
    .child(link(`${prefix}expand`, expanded ? "Collapse" : "Expand", () => run("layout.use", { name: expanded ? "default" : "focus" })))
    .child(link(`${prefix}close`, "Close", () => run("panel.show", { mod: "overseer" })));
}

// Up to two letters for a person: "Ada Lovelace" is AL, "ada" is AD.
export function initials(name) {
  const words = String(name ?? "").split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
  return (words[0] ?? "?").slice(0, 2).toUpperCase();
}

// How long something ran, in few words: `40s`, `12m`, `1h 5m`, `2d 3h`.
export function lasted(fromMs, toMs) {
  if (!fromMs) return "";
  const s = Math.max(0, ((toMs ?? Date.now()) - fromMs) / 1000);
  if (s < 60) return `${Math.floor(s)}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h`;
}

// How often a view asks the core who is on the team, in milliseconds.
const TEAM_EVERY = 15000;

// The team as `team.members` lists it, asked again at most every few
// seconds: `{teams}` once answered, `{missing}` (why) when the core cannot
// say (an older core), `{}` before the first answer. Kept on `view`, whose
// `cx` (from `init`) asks; `ask` stands in for the call.
export function teamOf(view, ask = () => call("team.members", {})) {
  if (!view.cx) return {};
  if (Date.now() - (view.teamAsked ?? 0) > TEAM_EVERY) {
    view.teamAsked = Date.now();
    view.cx.spawn(async (cx) => {
      try {
        view.team = { teams: (await ask()).teams ?? [] };
      } catch (e) {
        view.team = { missing: String(e?.message ?? e) };
      }
      cx.notify();
    });
  }
  return view.team ?? {};
}

// What teammates wrote to you that nobody has answered: unread messages in
// your inbox that carry `who` (the core sets it on mail from a teammate's
// device). Each shows who, their words (quoted, as theirs), its choices,
// Reply (`message.reply`, which also marks it read) and Mark handled
// (`message.markRead`); the core's read state decides what is shown.
// It also finds what you sent teammates that never arrived (`failed`
// deliveries, with the core's reason). `read` stands in for `message.inbox`.
export class TeamMail {
  constructor(cx, read = (params) => call("message.inbox", params)) {
    this.cx = cx;
    this.read = read;
    this.items = null;
    this.lost = []; // failed deliveries of what you sent, as inbox items
    this.to = []; // the addresses asked about for those
    this.at = 0;
    this.gone = new Set(); // answered or marked here, until the inbox says so
    this.open = null; // the message id whose Reply box is shown
    this.said = null; // {id, ok, text}: how the last reply went
    this.box = InputState.new({ placeholder: "Your reply, then Enter" });
    this.box.on("submit", (_, cx) => this.open && this.reply(this.open, this.box.value(), null, cx));
  }

  // Reads the inbox (and, for `to`, failed deliveries) again every few seconds.
  refresh(force = false) {
    // Mail moved (the core said so through the feed): read it now.
    const moved = core().mail ?? 0;
    if (moved !== this.moved) {
      this.moved = moved;
      force = true;
    }
    if (!force && Date.now() - this.at < MAIL_EVERY) return;
    this.at = Date.now();
    const to = this.to;
    this.cx.spawn(async (cx) => {
      try {
        this.items = (await this.read({ limit: 100 })).items ?? [];
        this.gone = new Set([...this.gone].filter((id) => this.items.some((x) => x.message.id === id)));
        const lost = [];
        for (const recipient of to) lost.push(...((await this.read({ recipient, state: ["failed"], limit: 20 })).items ?? []));
        this.lost = lost;
      } catch (_) {
        this.items = this.items ?? [];
      }
      cx.notify();
    });
  }

  // The unanswered messages from teammates, newest first; [] while the core
  // cannot say.
  list() {
    this.refresh();
    return (this.items ?? [])
      .filter(({ delivery, message }) => message?.who && ["notified", "held"].includes(delivery?.state) && !this.gone.has(message.id))
      .map((x) => x.message);
  }

  // What you sent to `addresses` that their core refused: `{message,
  // delivery}` with `delivery.reason`. Asked about on the next read.
  failed(addresses) {
    const want = [...new Set(addresses.filter(Boolean))].slice(0, 24);
    if (want.join() !== this.to.join()) {
      this.to = want;
      this.at = 0;
    }
    this.refresh();
    return this.lost.filter((x) => want.includes(x.delivery?.recipient));
  }

  // Replies to message `id` (with a choice when one is given).
  reply(id, text, choice, cx) {
    const body = String(text ?? "").trim() || (choice ? sentence(choice) : "");
    const m = (this.items ?? []).find((x) => x.message.id === id)?.message;
    if (!body || !m) return;
    this.step(id, `Replied to ${m.who}.`, () => call("message.reply", choice ? { message: id, body, choice } : { message: id, body }));
    cx.notify();
  }

  // Marks message `id` read without answering it.
  handled(id, cx) {
    this.step(id, "Marked handled.", () => call("message.markRead", { message: id }));
    cx.notify();
  }

  // Runs one core call about message `id`; on success it leaves the list.
  step(id, words, fn) {
    this.cx.spawn(async (cx) => {
      try {
        await fn();
        this.gone.add(id);
        this.open = null;
        this.box.set_value("");
        this.said = { id, ok: true, text: words };
        this.refresh(true);
      } catch (e) {
        this.said = { id, ok: false, text: `Not sent: ${refusal(e)}` };
      }
      cx.notify();
    });
  }

  // One message: who wrote and when, their words, its choices, Reply and
  // Mark handled.
  view(m, t) {
    const tok = t.tokens;
    const size = t.text;
    const key = m.id;
    const out = v_flex().id(`mail-${key}`).gap(px(6)).py(px(8));
    out.child(
      h_flex()
        .gap(px(8))
        .items_center()
        .text_size(px(size.small))
        .child(dot("signal", 6))
        .child(div().font_weight(600).text_color(tok.text).child(m.from.startsWith("human:") ? m.who : `${m.who}'s agent`))
        .child(div().text_color(tok.muted).child("wrote to you"))
        .child(div().flex_1())
        .child(div().text_color(tok.muted).child(ago(m.createdAtMs))),
    );
    out.child(div().pl(px(10)).border_l_2().border_color(tok.hairlineStrong).line_height(1.45).text_color(tok.textSoft).child(m.body));
    const row = h_flex().gap(px(6)).flex_wrap().items_center();
    (m.choices ?? []).forEach((c, i) => row.child(chip(`mail-choice-${key}-${i}`, sentence(c), (_, cx) => this.reply(key, "", c, cx), { small: true })));
    row.child(
      link(`mail-reply-${key}`, "Reply", (_, cx) => {
        this.open = this.open === key ? null : key;
        this.box.set_value("");
        cx.notify();
      }, { accent: this.open === key }),
    );
    row.child(link(`mail-handled-${key}`, "Mark handled", (_, cx) => this.handled(key, cx)));
    out.child(row);
    if (this.open === key) {
      out.child(
        h_flex()
          .gap(px(6))
          .items_center()
          .child(
            div()
              .id("mail-box")
              .relative()
              .flex_1()
              .min_w(0)
              .px(px(10))
              .py(px(4))
              .rounded(px(t.radius.control))
              .border_1()
              .border_color(tok.control ?? tok.hairlineStrong)
              .bg(tok.base)
              .child(Input.new(this.box))
              .child(Mark.new("mail-box")),
          )
          .child(button("mail-send", "Send", (_, cx) => this.reply(key, this.box.value(), null, cx), { small: true, primary: true })),
      );
    }
    if (this.said?.id === key) out.child(this.feedback(t));
    return out;
  }

  // How the last reply went, or nothing; a sent one leaves the list, so
  // the view shows this where the list was.
  feedback(t) {
    if (!this.said) return div();
    return div().text_size(px(t.text.small)).text_color(this.said.ok ? t.tones.done.ink : t.tones.failure.ink).child(this.said.text);
  }
}

// A message you sent that never arrived: its words and the core's reason.
export function undelivered(x, t) {
  return v_flex()
    .id(`undelivered-${x.message.id}`)
    .gap(px(2))
    .text_size(px(t.text.small))
    .child(div().text_color(t.tones.failure.ink).child(`Not delivered: ${x.delivery.reason ?? "their core refused it"}`))
    .child(div().min_w(0).truncate().text_color(t.tokens.muted).child(`“${x.message.body}”`));
}

// A teammate's run-log line in words, never ids: the core writes an
// approval as `asked a person (m-…): The agent asks to use Bash: …`; that
// person is the teammate (`who`), so it reads "Waiting on Ada's approval
// to run …".
export function plain(text, who) {
  const name = who ?? "their person";
  const s = String(text ?? "")
    .replace(/\s*\((?:m|g|d|r)-[0-9a-f]{6,}\)/g, "")
    .replace(/\b(?:m|g|d)-[0-9a-f]{12,}\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  let m;
  if ((m = /^asked a person: The agent asks to use Bash: (.*)$/s.exec(s))) return `Waiting on ${name}'s approval to run ${m[1]}`;
  if ((m = /^asked a person: The agent asks to use (\S+?):? (.*)$/s.exec(s))) return `Waiting on ${name}'s approval to use ${m[1]}: ${m[2]}`;
  if ((m = /^asked a person:? (.*)$/s.exec(s))) return `Asked ${name}: ${m[1]}`;
  return s;
}

// A core's refusal in plain words: the call's name dropped, and the
// "<name> needs to update Dispatch" refusal said as what to do.
export function refusal(e) {
  const why = String(e?.message ?? e).replace(/^`dispatch\.call`:\s*/, "");
  const behind = /([^:\s][^:]*?) needs to update Dispatch to get messages/.exec(why);
  if (behind) return `${behind[1]} needs to update Dispatch to get messages. Ask them to update; nothing was sent.`;
  return why;
}

// How often teammates' mail is read again, in milliseconds.
const MAIL_EVERY = 4000;

// Whose a mod, theme or layout of the app folder is (an entry of `files()`),
// as a small mark: "shipped", "yours", or "yours, over shipped" when yours
// is laid over a shipped one of the same name.
export function whose(e) {
  const t = theme();
  const tok = t.tokens;
  const mine = e.origin === "personal";
  const words = mine ? (e.overrides ? "yours, over shipped" : "yours") : "shipped";
  return div()
    .flex_none()
    .px(px(6))
    .h(px(18))
    .flex()
    .items_center()
    .rounded(px(t.radius.chip ?? 4))
    .border_1()
    .border_color(mine ? t.tones.accent.line : tok.hairlineStrong)
    .bg(mine ? t.tones.accent.soft : tok.panel)
    .text_size(px(11))
    .text_color(mine ? tok.accentInk : tok.muted)
    .child(words);
}
