// The board: a project's tasks as a list grouped by status, or as columns.
// Filter by words, priority and label. A task with a change its project's
// home has not sequenced yet is marked "not yet synced". Click a task to
// open its page. The project, mode and filters are kept between runs, and
// `panel.show {mod: "board", args: {project, mode, priority, label, words}}`
// opens it with any of them set (a key can open a saved view this way).

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { projects, tasks, claims, core, args, theme, px, run } from "dispatch";
import { note, viewControls } from "./ui.js";

// Statuses in board order; others go after, in the order first seen.
const STATUS_ORDER = ["triage", "backlog", "todo", "draft", "ready", "in-progress", "working", "review", "done", "landed", "canceled", "dropped"];
const PRIORITIES = ["urgent", "high", "medium", "low", "none"];
// Priority as bars, drawn in muted ink: urgent fills all three.
const PRIORITY_BARS = { urgent: 3, high: 3, medium: 2, low: 1, none: 0 };

function saved(key, fallback) {
  const v = localStorage.getItem(`board.${key}`);
  return v === null ? fallback : v;
}

function save(key, value) {
  if (value === null) localStorage.removeItem(`board.${key}`);
  else localStorage.setItem(`board.${key}`, value);
}

export default class Board extends View {
  init() {
    this.project = saved("project", null);
    this.mode = saved("mode", "list");
    this.priority = saved("priority", null);
    this.label = saved("label", null);
    this.search = InputState.new({ placeholder: "Filter by words", value: saved("words", "") });
    this.search.on("change", (_, cx) => {
      save("words", this.search.value());
      cx.notify();
    });
  }

  set(key, value, cx) {
    this[key] = value;
    save(key, value);
    cx.notify();
  }

  // Applies what `panel.show` asked for, once per request.
  applyArgs() {
    const a = args("board");
    const key = JSON.stringify(a);
    if (key === this.applied || Object.keys(a).length === 0) return;
    this.applied = key;
    for (const k of ["project", "mode", "priority", "label"]) {
      if (k in a) {
        this[k] = a[k];
        save(k, a[k]);
      }
    }
    if ("words" in a) {
      this.search.set_value(a.words ?? "");
      save("words", a.words ?? "");
    }
  }

  render(cx) {
    this.applyArgs();
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const mono = t.fonts.mono;
    const tone = (word) => t.tones[t.status[word] ?? "idle"];
    const root = v_flex().size_full().bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    if (core().state !== "connected") return root.child(note("The board appears once a core is connected."));
    const all = projects();
    if (all.length === 0) return root.child(note("No projects yet. Add one with `dispatch-core project add <folder>`."));
    const project = all.find((p) => p.id === this.project) ?? all[0];
    const claimed = new Set(claims().filter((c) => c.project === project.id).map((c) => c.task));
    const words = this.search.value().trim().toLowerCase();
    const mine = tasks({ project: project.id }).filter((x) => (x.fields.kind ?? "task") === "task");
    const labels = [...new Set(mine.flatMap((x) => x.fields.labels ?? []))].sort();
    const shown = mine.filter(
      (x) =>
        (!words || `${x.id} ${x.fields.title ?? ""}`.toLowerCase().includes(words)) &&
        (!this.priority || x.fields.priority === this.priority) &&
        (!this.label || (x.fields.labels ?? []).includes(this.label)),
    );
    const statuses = [...new Set(mine.map((x) => x.fields.status ?? "todo"))].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));

    // --- The header: projects as tabs, the mode, then filters.
    const tab = (id, label, on, onClick) =>
      div()
        .id(id)
        .flex()
        .items_center()
        .h(px(48))
        .px(px(4))
        .mr(px(12))
        .border_b(px(2))
        .border_color(on ? tok.accent : tok.panel)
        .text_size(px(on ? size.title : size.body))
        .font_weight(on ? 600 : 500)
        .text_color(on ? tok.text : tok.muted)
        .cursor_pointer()
        .hover((el) => el.text_color(tok.text))
        .on_click(onClick)
        .child(label);
    const control = (id, label, on, onClick) =>
      div()
        .id(id)
        .flex()
        .items_center()
        .h(px(28))
        .px(px(12))
        .rounded(px(t.radius.control))
        .text_size(px(size.small))
        .cursor_pointer()
        .border_1()
        .border_color(on ? tok.accent : tok.hairlineStrong)
        .bg(on ? t.tones.accent.soft : tok.panel)
        .text_color(on ? tok.accentInk : tok.textSoft)
        .hover((el) => el.bg(tok.raised))
        .on_click(onClick)
        .child(label);
    const modes = h_flex()
      .flex_none()
      .rounded(px(t.radius.control))
      .border_1()
      .border_color(tok.hairlineStrong)
      .overflow_hidden();
    for (const [m, label] of [["list", "List"], ["board", "Columns"]]) {
      modes.child(
        div()
          .id(`mode-${m}`)
          .px(px(12))
          .h(px(26))
          .flex()
          .items_center()
          .text_size(px(size.small))
          .font_weight(500)
          .cursor_pointer()
          .bg(this.mode === m ? tok.raised : tok.panel)
          .text_color(this.mode === m ? tok.text : tok.muted)
          .hover((el) => el.text_color(tok.text))
          .on_click((_, cx) => this.set("mode", m, cx))
          .child(label),
      );
    }
    const head = v_flex().flex_none().border_b_1().border_color(tok.hairline);
    head.child(
      h_flex()
        .px(px(16))
        .items_center()
        .border_b_1()
        .border_color(tok.hairline)
        .children(all.map((p) => tab(`project-${p.id}`, p.name, p.id === project.id, (_, cx) => this.set("project", p.id, cx))))
        .child(div().flex_1())
        .child(modes)
        .child(div().w(px(8)))
        .child(viewControls("board-")),
    );
    const filters = h_flex().px(px(16)).py(px(8)).gap(px(8)).items_center().flex_wrap();
    filters.child(
      div()
        .flex_none()
        .w(px(220))
        .px(px(8))
        .h(px(28))
        .flex()
        .items_center()
        .rounded(px(t.radius.control))
        .border_1()
        .border_color(tok.control)
        .bg(tok.base)
        .child(Input.new(this.search)),
    );
    filters.child(
      control("priority", this.priority ? `Priority: ${this.priority}` : "Any priority", !!this.priority, (_, cx) => {
        const i = this.priority ? PRIORITIES.indexOf(this.priority) + 1 : 0;
        this.set("priority", i < PRIORITIES.length ? PRIORITIES[i] : null, cx);
      }),
    );
    for (const l of labels) {
      filters.child(control(`label-${l}`, l, this.label === l, (_, cx) => this.set("label", this.label === l ? null : l, cx)));
    }
    filters.child(div().flex_1()).child(div().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(`${shown.length} of ${mine.length}`));
    head.child(filters);
    root.child(head);

    if (shown.length === 0) {
      return root.child(note(mine.length === 0 ? "No tasks in this project yet. Tell the Overseer what to build." : "No task matches the filters. Clear one to see more."));
    }

    // --- Pieces of a task.
    const bars = (p) => {
      const n = PRIORITY_BARS[p] ?? 0;
      const out = h_flex().flex_none().w(px(16)).h(px(12)).gap(px(2)).items_end();
      for (let i = 0; i < 3; i++) {
        const on = i < n;
        out.child(
          div()
            .w(px(3))
            .h(px(4 + i * 4))
            .rounded(px(1))
            .bg(on ? (p === "urgent" ? tok.text : tok.muted) : tok.hairlineStrong),
        );
      }
      return out;
    };
    const marks = (x) => {
      const out = h_flex().gap(px(8)).items_center().text_size(px(size.small));
      if (x.pending) out.child(div().flex_none().text_color(tok.muted).child("not yet synced"));
      if (claimed.has(x.id)) out.child(div().flex_none().text_color(t.tones.working.ink).child("claimed"));
      for (const l of x.fields.labels ?? []) {
        out.child(div().flex_none().px(px(6)).rounded(px(4)).border_1().border_color(tok.hairlineStrong).text_color(tok.muted).child(l));
      }
      return out;
    };
    const status = (s) =>
      h_flex()
        .gap(px(6))
        .items_center()
        .child(div().flex_none().size(px(8)).rounded(px(4)).bg(tone(s).tone))
        .child(div().min_w(0).truncate().text_size(px(size.small)).text_color(tone(s).ink).child(s));
    const open = (x) => () => run("task.open", { project: x.project, id: x.id });

    // In a narrow pane the title is the last to give way: it keeps room for
    // about twelve characters, the id shrinks away first, then the marks,
    // then the status down to its dot.
    const row = (x) =>
      h_flex()
        .id(`task-${x.id}`)
        .gap(px(12))
        .px(px(16))
        .h(px(36))
        .items_center()
        .border_b_1()
        .border_color(tok.hairline)
        .cursor_pointer()
        .hover((el) => el.bg(tok.raised))
        .on_click(open(x))
        .child(bars(x.fields.priority))
        .child(div().w(px(88)).min_w(0).flex_shrink(1000).truncate().text_size(px(size.small)).text_color(tok.muted).font_family(mono).child(x.id))
        .child(div().flex_1().min_w(px(100)).truncate().font_weight(500).child(x.fields.title ?? "Untitled"))
        .child(marks(x).min_w(0).flex_shrink(10).overflow_hidden())
        .child(div().w(px(104)).min_w(px(10)).flex_shrink(1).overflow_hidden().child(status(x.fields.status ?? "todo")));
    const card = (x) =>
      v_flex()
        .id(`card-${x.id}`)
        .gap(px(4))
        .px(px(12))
        .py(px(8))
        .rounded(px(t.radius.control))
        .bg(tok.panel)
        .border_1()
        .border_color(tok.hairline)
        .cursor_pointer()
        .hover((el) => el.border_color(tok.hairlineStrong))
        .on_click(open(x))
        .child(h_flex().gap(px(8)).items_center().child(bars(x.fields.priority)).child(div().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(x.id)))
        .child(div().font_weight(500).child(x.fields.title ?? "Untitled"))
        .child(marks(x));
    const groupHead = (s, n) =>
      h_flex()
        .gap(px(8))
        .items_center()
        .child(status(s))
        .child(div().font_family(mono).text_size(px(size.small)).text_color(tok.muted).child(String(n)));

    if (this.mode === "board") {
      const columns = h_flex().id("board-columns").flex_1().min_h(0).gap(px(12)).p(px(12)).overflow_x_scroll().items_start();
      for (const s of statuses) {
        const members = shown.filter((x) => (x.fields.status ?? "todo") === s);
        columns.child(
          v_flex()
            .id(`column-${s}`)
            .w(px(264))
            .flex_none()
            .max_h_full()
            .gap(px(8))
            .overflow_y_scroll()
            .child(div().px(px(4)).py(px(4)).child(groupHead(s, members.length)))
            .children(members.map(card)),
        );
      }
      return root.child(columns);
    }
    const list = v_flex().id("board-list").flex_1().min_h(0).overflow_y_scroll();
    for (const s of statuses) {
      const members = shown.filter((x) => (x.fields.status ?? "todo") === s);
      if (members.length === 0) continue;
      list.child(div().px(px(16)).pt(px(16)).pb(px(8)).border_b_1().border_color(tok.hairline).child(groupHead(s, members.length)));
      list.children(members.map(row));
    }
    return root.child(list);
  }
}

function rank(status) {
  const i = STATUS_ORDER.indexOf(status);
  return i === -1 ? STATUS_ORDER.length : i;
}
