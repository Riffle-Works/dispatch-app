// The task page: a task's fields, its records (comments, findings, ledger
// and evidence), the mail about it, and its runs. Opened by `task.open`.
// Status and priority change in place; a comment is one line and Enter.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { task, tasks, runs, claims, core, args, recent, theme, settings, px, run, call } from "dispatch";

const PRIORITIES = ["urgent", "high", "medium", "low", "none"];
const KIND_TITLE = { comment: "Comment", finding: "Finding", ledger: "Ledger", evidence: "Evidence" };

// A moment as `2026-11-12 14:05`, or nothing.
function when(ms) {
  if (!ms) return "";
  const d = new Date(ms);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

// Expand (the whole window) or Collapse, and Close (back to the Overseer).
function viewControls(t) {
  const tok = t.tokens;
  const expanded = settings().layout === "focus";
  const control = (id, label, onClick) =>
    div()
      .id(id)
      .flex_none()
      .px(px(8))
      .h(px(24))
      .flex()
      .items_center()
      .rounded(px(t.radius.control))
      .cursor_pointer()
      .text_color(tok.textSoft)
      .hover((el) => el.bg(tok.raised).text_color(tok.text))
      .on_click(onClick)
      .child(label);
  return h_flex()
    .gap(px(4))
    .child(control("expand", expanded ? "Collapse" : "Expand", () => run("layout.use", { name: expanded ? "default" : "focus" })))
    .child(control("close", "Close", () => run("panel.show", { mod: "overseer" })));
}

function text(entry) {
  if (typeof entry === "string") return entry;
  if (entry && typeof entry.text === "string") return entry.text;
  return JSON.stringify(entry);
}

export default class TaskPage extends View {
  init(_props, cx) {
    this.cx = cx;
    this.thread = null; // mail mentioning the task, once read
    this.threadFor = null;
    this.focused = false;
    this.comment = InputState.new({ placeholder: "Add a comment and press Enter" });
    this.comment.on("submit", (_, cx) => {
      const body = this.comment.value().trim();
      const at = args("task");
      if (!body || !at.id) return;
      run("task.comment", { project: at.project, id: at.id, text: body });
      this.comment.set_value("");
      cx.notify();
    });
    this.comment.on("focus", (_, cx) => {
      this.focused = true;
      cx.notify();
    });
    this.comment.on("blur", (_, cx) => {
      this.focused = false;
      cx.notify();
    });
  }

  // Reads the mail that mentions this task; the snapshot does not carry mail.
  readThread(id) {
    if (this.threadFor === id) return;
    this.threadFor = id;
    this.thread = null;
    this.cx.spawn(async (cx) => {
      try {
        const inbox = await call("message.inbox", { limit: 200 });
        const all = inbox.items ?? [];
        this.thread = all.filter((m) => JSON.stringify(m).includes(id));
        this.threadError = null;
      } catch (e) {
        this.thread = [];
        this.threadError = `The mail could not be read: ${e}`;
      }
      cx.notify();
    });
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const mono = t.fonts.mono;
    const tone = (word) => t.tones[t.status[word] ?? "idle"];
    const page = v_flex().id("task-page").size_full().overflow_y_scroll().bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    const note = (s) => div().px(px(16)).py(px(12)).text_color(tok.muted).child(s);
    const at = args("task");
    if (!at.id) return page.child(note("Open a task from the board to see it here."));
    if (core().state !== "connected") return page.child(note("The task appears once a core is connected."));
    const x = task(at.project, at.id);
    if (!x) return page.child(note(`No task ${at.id} in this project. It may have been removed.`));
    // New mail since the last read: read the thread again.
    const mail = recent().filter((e) => e.type === "message.sent").map((e) => e.seq);
    const latest = mail.length ? Math.max(...mail) : 0;
    if (latest !== this.mailSeq) {
      this.mailSeq = latest;
      this.threadFor = null;
    }
    this.readThread(x.id);
    const f = x.fields;
    const set = (fields) => () => run("task.set", { project: x.project, id: x.id, ...fields });
    const dot = (colour) => div().flex_none().size(px(8)).rounded(px(4)).bg(colour);
    // A choice in a segmented row: the chosen one raised and outlined.
    const choice = (id, label, on, onClick, mark) =>
      h_flex()
        .id(id)
        .gap(px(6))
        .items_center()
        .h(px(24))
        .px(px(8))
        .rounded(px(t.radius.control))
        .text_size(px(size.small))
        .cursor_pointer()
        .border_1()
        .border_color(on ? tok.hairlineStrong : tok.panel)
        .bg(on ? tok.raised : tok.panel)
        .text_color(on ? tok.text : tok.muted)
        .font_weight(on ? 500 : 400)
        .hover((el) => el.bg(tok.raised))
        .on_click(onClick)
        .children(mark ? [mark] : [])
        .child(label);
    const section = (title, count) =>
      h_flex()
        .mt(px(24))
        .mb(px(8))
        .pb(px(4))
        .gap(px(8))
        .items_center()
        .border_b_1()
        .border_color(tok.hairline)
        .child(div().font_weight(600).child(title))
        .children(count == null ? [] : [div().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(String(count))]);
    const label = (s) => div().w(px(88)).flex_none().text_size(px(size.small)).text_color(tok.muted).child(s);

    // --- The head: back, id, title, status and priority.
    const seen = tasks({ project: x.project }).map((y) => y.fields.status);
    const statuses = [...new Set(["draft", "ready", "working", "review", "landed", ...seen])];
    const head = v_flex().flex_none().gap(px(8)).px(px(24)).pt(px(16)).pb(px(16)).border_b_1().border_color(tok.hairline);
    const top = h_flex().gap(px(12)).items_center().text_size(px(size.small)).text_color(tok.muted);
    top.child(div().id("back").flex_none().cursor_pointer().text_color(tok.accentInk).hover((el) => el.text_color(tok.text)).on_click(() => run("panel.back")).child("Back"));
    top.child(div().min_w(0).truncate().font_family(mono).child(x.id));
    if (x.pending) top.child(div().child("not yet synced"));
    top.child(div().flex_1());
    top.child(viewControls(t));
    head.child(top);
    head.child(div().text_size(px(size.heading)).font_weight(600).line_height(1.35).child(f.title ?? "Untitled"));
    head.child(
      h_flex()
        .flex_wrap()
        .gap(px(4))
        .items_center()
        .child(label("Status"))
        .children(statuses.map((s) => choice(`status-${s}`, s, f.status === s, set({ status: s }), dot(tone(s).tone)))),
    );
    head.child(
      h_flex()
        .flex_wrap()
        .gap(px(4))
        .items_center()
        .child(label("Priority"))
        .children(PRIORITIES.map((p) => choice(`priority-${p}`, p, f.priority === p, set({ priority: p })))),
    );
    page.child(head);

    // --- Facts, as dense rows.
    const holders = claims().filter((c) => c.project === x.project && c.task === x.id).map((c) => c.holder);
    const facts = [
      ["Assignee", f.assignee && f.assignee !== "none" ? f.assignee : "Nobody", false],
      ["Labels", (f.labels ?? []).join(", ") || "None", false],
      ["Parent", f.parent ?? "None", !!f.parent],
      ["Writes", (f.writes ?? []).join(", ") || "Not declared", !!(f.writes ?? []).length],
      ["Claimed by", holders.join(", ") || "Nobody", !!holders.length],
      ["Updated", f.updated ? when(Date.parse(f.updated)) : "", true],
    ];
    const body = v_flex().flex_none().px(px(24)).pb(px(24));
    const factList = v_flex().mt(px(8));
    for (const [k, v, isCode] of facts) {
      factList.child(
        h_flex()
          .gap(px(8))
          .py(px(4))
          .border_b_1()
          .border_color(tok.hairline)
          .child(label(k))
          .child(div().flex_1().min_w(0).truncate().text_color(tok.textSoft).font_family(isCode ? mono : t.fonts.ui).text_size(px(isCode ? size.small : size.body)).child(String(v))),
      );
    }
    body.child(factList);

    body.child(section("Description"));
    if (!f.body) body.child(div().text_color(tok.muted).child("No description yet."));
    for (const para of String(f.body ?? "").split(/\n{2,}/)) {
      const p = para.trim();
      if (!p) continue;
      const heading = /^#{1,6}\s+(.*)$/.exec(p);
      body.child(
        heading
          ? div().mt(px(8)).mb(px(4)).font_weight(600).child(heading[1])
          : div().max_w(px(640)).mb(px(8)).line_height(1.5).text_color(tok.textSoft).child(p),
      );
    }

    // --- Records, oldest first.
    body.child(section("Activity", x.records.length));
    if (!x.records.length) body.child(div().text_color(tok.muted).child("Nothing yet. A comment below starts it."));
    for (const r of x.records) {
      const finding = r.kind === "finding";
      body.child(
        h_flex()
          .py(px(8))
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(px(2))
              .pl(px(12))
              .border_l(px(3))
              .border_color(finding ? t.tones.working.tone : tok.hairlineStrong)
              .child(
                h_flex()
                  .gap(px(8))
                  .text_size(px(size.small))
                  .text_color(tok.muted)
                  .child(div().font_weight(500).text_color(finding ? t.tones.working.ink : tok.textSoft).child(KIND_TITLE[r.kind] ?? r.kind))
                  .child(div().child(r.actor))
                  .child(div().flex_1())
                  .child(div().font_family(mono).child(when(r.atMs))),
              )
              .child(div().max_w(px(640)).line_height(1.5).child(text(r.entry))),
          ),
      );
    }
    body.child(
      div()
        .mt(px(8))
        .px(px(12))
        .py(px(6))
        .rounded(px(t.radius.control))
        .border_1()
        .border_color(this.focused ? tok.focus : tok.control)
        .bg(tok.base)
        .child(Input.new(this.comment)),
    );

    // --- The thread: mail about this task.
    body.child(section("Thread", this.thread ? this.thread.length : null));
    if (this.thread === null) body.child(div().text_color(tok.muted).child("Reading the mail…"));
    else if (this.thread.length === 0) body.child(div().text_color(tok.muted).child(this.threadError ?? "No mail mentions this task."));
    for (const item of this.thread ?? []) {
      const m = item.message ?? item;
      body.child(
        v_flex()
          .py(px(8))
          .gap(px(2))
          .border_b_1()
          .border_color(tok.hairline)
          .child(
            h_flex()
              .gap(px(8))
              .text_size(px(size.small))
              .text_color(tok.muted)
              .child(div().font_weight(500).text_color(tok.textSoft).child(m.from ?? ""))
              .child(div().child(m.kind ?? ""))
              .child(div().flex_1())
              .child(div().font_family(mono).child(when(m.createdAtMs))),
          )
          .child(div().max_w(px(640)).line_height(1.5).child(m.body ?? "")),
      );
    }

    // --- Runs.
    const mine = runs({ project: x.project, task: x.id });
    body.child(section("Runs", mine.length));
    if (mine.length === 0) body.child(div().text_color(tok.muted).child("No agent has run on this task yet. Ask the Overseer to send one."));
    for (const r of mine) {
      const row = h_flex()
        .id(`run-${r.id}`)
        .h(px(36))
        .gap(px(12))
        .px(px(4))
        .items_center()
        .border_b_1()
        .border_color(tok.hairline)
        .child(dot(tone(r.state).tone))
        .child(div().w(px(80)).flex_none().text_size(px(size.small)).text_color(tone(r.state).ink).child(r.state))
        .child(div().flex_none().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(r.id))
        .child(div().flex_1().min_w(0).truncate().child(r.agent))
        .child(div().flex_none().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(`$${(r.costUsd ?? 0).toFixed(2)}`))
        .child(div().flex_none().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(`${r.turns ?? 0} turns`));
      row.cursor_pointer().hover((el) => el.bg(tok.raised)).on_click(() => run("run.open", { run: r.id }));
      body.child(row);
    }
    return page.child(body);
  }
}
