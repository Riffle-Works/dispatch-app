// The task page: a task's fields, its records (comments, findings, ledger
// and evidence), the mail about it, and its runs. Opened by `task.open`.
// Status and priority change in place; a comment is one line and Enter.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { task, tasks, runs, claims, core, args, recent, theme, px, run, call } from "dispatch";

const PRIORITIES = ["urgent", "high", "medium", "low", "none"];
const KIND_TITLE = { comment: "Comment", finding: "Finding", ledger: "Ledger", evidence: "Evidence" };

function when(ms) {
  if (!ms) return "";
  return new Date(ms).toISOString().replace("T", " ").slice(0, 16);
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
    this.comment = InputState.new({ placeholder: "Add a comment and press Enter" });
    this.comment.on("submit", (_, cx) => {
      const body = this.comment.value().trim();
      const at = args("task");
      if (!body || !at.id) return;
      run("task.comment", { project: at.project, id: at.id, text: body });
      this.comment.set_value("");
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
    const tone = (word) => t.tones[t.status[word] ?? "muted"];
    const page = v_flex().id("task-page").size_full().overflow_y_scroll().bg(tok.surface).text_color(tok.text);
    const note = (s) => div().p(px(16)).text_color(tok.text3).child(s);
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
    const chip = (id, label, on, onClick, colour) =>
      div()
        .id(id)
        .px(px(7))
        .py(px(2))
        .rounded(px(4))
        .text_size(px(11))
        .cursor_pointer()
        .border_1()
        .border_color(on ? colour ?? tok.accent : tok.border)
        .bg(on ? tok.surface3 : tok.surface)
        .text_color(on ? tok.text : tok.text3)
        .hover((el) => el.bg(tok.surface2))
        .on_click(onClick)
        .child(label);
    const section = (title) => div().mt(px(14)).mb(px(6)).text_size(px(11)).text_color(tok.text3).child(title);
    const label = (s) => div().w(px(72)).flex_none().text_size(px(11)).text_color(tok.text3).child(s);

    // --- Fields.
    const seen = tasks({ project: x.project }).map((y) => y.fields.status);
    const statuses = [...new Set(["draft", "ready", "working", "review", "landed", ...seen])];
    const head = v_flex().gap(px(6)).px(px(16)).pt(px(14));
    const top = h_flex().gap(px(8)).text_size(px(11)).text_color(tok.text3).child(div().min_w(0).truncate().font_family("Menlo").child(x.id));
    if (x.pending) top.child(div().text_color(t.tones.warning.ink).child("not yet synced"));
    top.child(div().flex_1()).child(div().id("back").flex_none().cursor_pointer().text_color(tok.accentInk).on_click(() => run("panel.back")).child("Back"));
    head.child(top);
    head.child(div().text_size(px(18)).child(f.title ?? "(untitled)"));
    head.child(
      h_flex()
        .flex_wrap()
        .gap(px(4))
        .child(label("Status"))
        .children(statuses.map((s) => chip(`status-${s}`, s, f.status === s, set({ status: s }), tone(s).tone))),
    );
    head.child(
      h_flex()
        .flex_wrap()
        .gap(px(4))
        .child(label("Priority"))
        .children(PRIORITIES.map((p) => chip(`priority-${p}`, p, f.priority === p, set({ priority: p })))),
    );
    const holders = claims().filter((c) => c.project === x.project && c.task === x.id).map((c) => c.holder);
    const facts = [
      ["Assignee", f.assignee && f.assignee !== "none" ? f.assignee : "nobody"],
      ["Labels", (f.labels ?? []).join(", ") || "none"],
      ["Parent", f.parent ?? "none"],
      ["Writes", (f.writes ?? []).join(", ") || "not declared"],
      ["Claimed by", holders.join(", ") || "nobody"],
      ["Updated", f.updated ?? ""],
    ];
    for (const [k, v] of facts) {
      head.child(h_flex().gap(px(4)).text_size(px(12)).child(label(k)).child(div().flex_1().min_w(0).text_color(tok.text2).child(String(v))));
    }
    page.child(head);

    const body = v_flex().px(px(16)).pb(px(16));
    body.child(section("Description"));
    body.child(div().text_size(px(13)).text_color(tok.text2).child(f.body || "No description."));

    // --- Records, oldest first.
    body.child(section(`Activity (${x.records.length})`));
    for (const r of x.records) {
      const finding = r.kind === "finding";
      body.child(
        v_flex()
          .gap(px(2))
          .mb(px(6))
          .p(px(8))
          .rounded(px(6))
          .bg(finding ? t.tones.info.soft : tok.surface2)
          .child(
            h_flex()
              .gap(px(8))
              .text_size(px(11))
              .text_color(tok.text3)
              .child(div().text_color(finding ? t.tones.info.ink : tok.text2).child(KIND_TITLE[r.kind] ?? r.kind))
              .child(r.actor)
              .child(when(r.atMs)),
          )
          .child(div().text_size(px(13)).child(text(r.entry))),
      );
    }
    body.child(div().mt(px(4)).px(px(6)).py(px(3)).rounded(px(4)).border_1().border_color(tok.controlBorder).child(Input.new(this.comment)));

    // --- The thread: mail about this task.
    body.child(section("Thread"));
    if (this.thread === null) body.child(div().text_size(px(12)).text_color(tok.text3).child("Reading the mail…"));
    else if (this.thread.length === 0) {
      body.child(div().text_size(px(12)).text_color(tok.text3).child(this.threadError ?? "No mail mentions this task."));
    }
    for (const item of this.thread ?? []) {
      const m = item.message ?? item;
      body.child(
        v_flex()
          .mb(px(4))
          .child(h_flex().gap(px(8)).text_size(px(11)).text_color(tok.text3).child(m.from ?? "").child(m.kind ?? "").child(when(m.createdAtMs)))
          .child(div().text_size(px(13)).child(m.body ?? "")),
      );
    }

    // --- Runs.
    const mine = runs({ project: x.project, task: x.id });
    body.child(section(`Runs (${mine.length})`));
    if (mine.length === 0) body.child(div().text_size(px(12)).text_color(tok.text3).child("No agent has run on this task."));
    for (const r of mine) {
      const row = h_flex()
        .id(`run-${r.id}`)
        .flex_wrap()
        .gap(px(10))
        .py(px(4))
        .text_size(px(12))
        .child(div().font_family("Menlo").text_color(tok.text3).child(r.id))
        .child(div().text_color(tone(r.state).ink).child(r.state))
        .child(div().text_color(tok.text2).child(r.agent))
        .child(div().text_color(tok.text3).child(`$${(r.costUsd ?? 0).toFixed(2)} · ${r.turns ?? 0} turns`));
      if (r.session) row.cursor_pointer().hover((el) => el.bg(tok.surface2)).on_click(() => run("session.open", { id: r.session }));
      body.child(row);
    }
    return page.child(body);
  }
}
