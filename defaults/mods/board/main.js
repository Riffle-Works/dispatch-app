// The board: a project's tasks as a list grouped by status, or as columns.
// Filter by words, priority and label. A task with a change its project's
// home has not sequenced yet is marked "not yet synced". Click a task to
// open its page. The project, mode and filters are kept between runs, and
// `panel.show {mod: "board", args: {project, mode, priority, label, words}}`
// opens it with any of them set (a key can open a saved view this way).

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { projects, tasks, claims, core, args, theme, px, run } from "dispatch";

// Statuses in board order; others go after, in the order first seen.
const STATUS_ORDER = ["triage", "backlog", "todo", "draft", "ready", "in-progress", "working", "review", "done", "landed", "canceled", "dropped"];
const PRIORITIES = ["urgent", "high", "medium", "low", "none"];
const PRIORITY_MARK = { urgent: "!!!", high: "!!", medium: "!", low: "·", none: "" };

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
    this.search = InputState.new({ placeholder: "Filter by words…", value: saved("words", "") });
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
    const tone = (word) => t.tones[t.status[word] ?? "muted"];
    const root = v_flex().size_full().bg(tok.surface).text_color(tok.text);
    if (core().state !== "connected") {
      return root.child(div().p(px(16)).text_color(tok.text3).child("The board appears once a core is connected."));
    }
    const all = projects();
    if (all.length === 0) {
      return root.child(div().p(px(16)).text_color(tok.text3).child("No projects yet. Add one with `dispatch-core project add <folder>`."));
    }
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
    const statuses = [...new Set(mine.map((x) => x.fields.status ?? "todo"))].sort(
      (a, b) => rank(a) - rank(b) || a.localeCompare(b),
    );

    // --- The header: projects, mode, filters.
    const chip = (id, label, on, onClick) =>
      div()
        .id(id)
        .px(px(8))
        .py(px(3))
        .rounded(px(4))
        .text_size(px(12))
        .cursor_pointer()
        .border_1()
        .border_color(on ? tok.accent : tok.borderStrong)
        .bg(on ? t.tones.accent.soft : tok.surface)
        .text_color(on ? tok.text : tok.text2)
        .hover((el) => el.bg(tok.surface2))
        .on_click(onClick)
        .child(label);
    const head = v_flex().flex_none().gap(px(8)).px(px(12)).py(px(10)).border_b_1().border_color(tok.border);
    head.child(
      h_flex()
        .gap(px(6))
        .items_center()
        .flex_wrap()
        .children(all.map((p) => chip(`project-${p.id}`, p.name, p.id === project.id, (_, cx) => this.set("project", p.id, cx))))
        .child(div().flex_1())
        .child(chip("mode-list", "List", this.mode === "list", (_, cx) => this.set("mode", "list", cx)))
        .child(chip("mode-board", "Board", this.mode === "board", (_, cx) => this.set("mode", "board", cx))),
    );
    const filters = h_flex()
      .gap(px(6))
      .items_center()
      .flex_wrap()
      .child(div().flex_none().w(px(220)).px(px(6)).py(px(2)).rounded(px(4)).border_1().border_color(tok.controlBorder).child(Input.new(this.search)));
    filters.child(
      chip("priority", this.priority ? `Priority: ${this.priority}` : "Any priority", !!this.priority, (_, cx) => {
        const i = this.priority ? PRIORITIES.indexOf(this.priority) + 1 : 0;
        this.set("priority", i < PRIORITIES.length ? PRIORITIES[i] : null, cx);
      }),
    );
    for (const l of labels) {
      filters.child(chip(`label-${l}`, l, this.label === l, (_, cx) => this.set("label", this.label === l ? null : l, cx)));
    }
    filters.child(div().flex_1()).child(div().text_size(px(11)).text_color(tok.text3).child(`${shown.length} of ${mine.length}`));
    head.child(filters);
    root.child(head);

    if (shown.length === 0) {
      return root.child(
        div().p(px(16)).text_color(tok.text3).child(mine.length === 0 ? "No tasks in this project yet." : "No task matches the filters."),
      );
    }

    // --- One task, as a row or a card.
    const marks = (x) => {
      const out = h_flex().gap(px(6)).items_center().text_size(px(11));
      if (x.pending) out.child(div().flex_none().text_color(t.tones.warning.ink).child("not yet synced"));
      if (claimed.has(x.id)) out.child(div().flex_none().text_color(t.tones.info.ink).child("claimed"));
      for (const l of x.fields.labels ?? []) {
        out.child(div().flex_none().px(px(5)).rounded(px(3)).bg(tok.surface3).text_color(tok.text2).child(l));
      }
      return out;
    };
    const status = (x) => {
      const s = x.fields.status ?? "todo";
      return h_flex()
        .gap(px(5))
        .items_center()
        .child(div().flex_none().size(px(8)).rounded(px(4)).border_1().border_color(tone(s).tone).bg(tone(s).soft))
        .child(div().min_w(0).truncate().text_size(px(11)).text_color(tone(s).ink).child(s));
    };
    const open = (x) => () => run("task.open", { project: x.project, id: x.id });
    // In a narrow pane the title is the last to give way: it keeps room for
    // about twelve characters, the id shrinks away first, then the marks,
    // then the status down to its dot.
    const row = (x) =>
      h_flex()
        .id(`task-${x.id}`)
        .gap(px(8))
        .px(px(12))
        .py(px(6))
        .items_center()
        .border_b_1()
        .border_color(tok.divider)
        .cursor_pointer()
        .hover((el) => el.bg(tok.surface2))
        .on_click(open(x))
        .child(div().flex_none().w(px(18)).text_size(px(11)).text_color(t.tones.danger.ink).child(PRIORITY_MARK[x.fields.priority] ?? ""))
        .child(div().w(px(92)).min_w(0).flex_shrink(1000).truncate().text_size(px(11)).text_color(tok.text3).font_family("Menlo").child(x.id))
        .child(div().flex_1().min_w(px(100)).truncate().child(x.fields.title ?? "(untitled)"))
        .child(marks(x).min_w(0).flex_shrink(10).overflow_hidden())
        .child(div().w(px(110)).min_w(px(10)).flex_shrink(1).overflow_hidden().child(status(x)));
    const card = (x) =>
      v_flex()
        .id(`card-${x.id}`)
        .gap(px(4))
        .p(px(8))
        .rounded(px(6))
        .bg(tok.surface)
        .border_1()
        .border_color(tok.border)
        .cursor_pointer()
        .hover((el) => el.border_color(tok.borderStrong))
        .on_click(open(x))
        .child(
          h_flex()
            .gap(px(6))
            .text_size(px(11))
            .text_color(tok.text3)
            .child(div().font_family("Menlo").child(x.id))
            .child(div().text_color(t.tones.danger.ink).child(PRIORITY_MARK[x.fields.priority] ?? "")),
        )
        .child(div().text_size(px(13)).child(x.fields.title ?? "(untitled)"))
        .child(marks(x));

    if (this.mode === "board") {
      const columns = h_flex().id("board-columns").flex_1().min_h(0).gap(px(10)).p(px(10)).overflow_x_scroll().items_start();
      for (const s of statuses) {
        const members = shown.filter((x) => (x.fields.status ?? "todo") === s);
        columns.child(
          v_flex()
            .id(`column-${s}`)
            .w(px(260))
            .flex_none()
            .max_h_full()
            .gap(px(6))
            .p(px(8))
            .rounded(px(8))
            .bg(tok.sunken)
            .overflow_y_scroll()
            .child(h_flex().gap(px(6)).child(status({ fields: { status: s } })).child(div().text_size(px(11)).text_color(tok.text3).child(String(members.length))))
            .children(members.map(card)),
        );
      }
      return root.child(columns);
    }
    const list = v_flex().id("board-list").flex_1().min_h(0).overflow_y_scroll();
    for (const s of statuses) {
      const members = shown.filter((x) => (x.fields.status ?? "todo") === s);
      if (members.length === 0) continue;
      list.child(
        h_flex()
          .gap(px(8))
          .px(px(12))
          .py(px(6))
          .bg(tok.sunken)
          .border_b_1()
          .border_color(tok.border)
          .child(status({ fields: { status: s } }))
          .child(div().text_size(px(11)).text_color(tok.text3).child(String(members.length))),
      );
      list.children(members.map(row));
    }
    return root.child(list);
  }
}

function rank(status) {
  const i = STATUS_ORDER.indexOf(status);
  return i === -1 ? STATUS_ORDER.length : i;
}
