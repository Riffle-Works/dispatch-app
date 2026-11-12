// Coming in: what arrives for you, beside the Overseer. "Needs you" first,
// oldest first: each thing waiting on you (an agent's approval, a question,
// a run ready to merge or one that failed) with its answers as buttons,
// which answer it at once. Then the notifications: what the Overseer
// flagged, newest first, with "Mark all read".

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { overseer, task, core, theme, px, run, Mark } from "dispatch";

// Which group each kind of waiting item sits in, and the word on its badge.
const KINDS = {
  gate: ["Work", "approval"],
  question: ["Work", "question"],
  review: ["Landing", "ready"],
  failed: ["Failed", "failed"],
  departure: ["Team", "leaving"],
};

// How long a new item stays lit before it settles, in milliseconds.
const PULSE_MS = 900;

export default class ComingIn extends View {
  init(_props, cx) {
    this.cx = cx;
    this.folded = localStorage.getItem("comingin.folded") === "1";
    this.seen = null; // items already shown, so only a new one pulses
    this.lit = new Set();
  }

  // Lights items that were not there on the last draw, once. The first
  // draw lights nothing; nothing lights while motion is reduced.
  pulse(items, t) {
    const ids = items.map((it) => it.item);
    if (this.seen === null || t.reduceMotion) {
      this.seen = new Set(ids);
      return;
    }
    const fresh = ids.filter((id) => !this.seen.has(id));
    for (const id of ids) this.seen.add(id);
    if (!fresh.length) return;
    for (const id of fresh) this.lit.add(id);
    this.cx.spawn(async (cx) => {
      await cx.sleep(PULSE_MS);
      for (const id of fresh) this.lit.delete(id);
      cx.notify();
    });
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const root = v_flex().id("coming-in").size_full().overflow_y_scroll().px(px(24)).pt(px(12)).pb(px(16)).gap(px(8)).bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    if (core().state !== "connected") return root;
    const o = overseer();
    const items = [...o.items].sort((a, b) => a.atMs - b.atMs);
    this.pulse(items, t);
    const flags = o.lines.filter((l) => l.role === "report").reverse();
    const readUpTo = Number(localStorage.getItem("comingin.read") ?? 0);
    const unread = flags.filter((l) => l.n > readUpTo).length;

    root.child(head("Coming in", items.length + unread, t));

    // --- Needs you, grouped by what it is.
    const card = v_flex().id("needs-you").flex_none().rounded(px(8)).border_1().border_color(tok.hairline).overflow_hidden();
    card.child(
      h_flex()
        .id("needs-you-head")
        .h(px(36))
        .px(px(12))
        .gap(px(8))
        .items_center()
        .cursor_pointer()
        .bg(tok.raised)
        .on_click((_, cx) => {
          this.folded = !this.folded;
          localStorage.setItem("comingin.folded", this.folded ? "1" : "0");
          cx.notify();
        })
        .child(div().w(px(10)).text_size(px(size.small)).text_color(tok.muted).child(this.folded ? "›" : "⌄"))
        .child(div().font_weight(600).child(`Needs you · ${items.length}`))
        .child(div().text_size(px(size.small)).text_color(tok.muted).child("oldest first")),
    );
    if (!this.folded) {
      if (!items.length) {
        card.child(div().px(px(12)).py(px(12)).border_t_1().border_color(tok.hairline).text_size(px(size.small)).text_color(tok.muted).child("Nothing waits on you. Answers the agents need show up here."));
      }
      const groups = [...new Set(items.map((it) => (KINDS[it.kind] ?? ["Other"])[0]))];
      for (const g of groups) {
        const members = items.filter((it) => (KINDS[it.kind] ?? ["Other"])[0] === g);
        card.child(
          h_flex()
            .px(px(12))
            .pt(px(10))
            .pb(px(2))
            .gap(px(6))
            .border_t_1()
            .border_color(tok.hairline)
            .text_size(px(size.small))
            .text_color(tok.muted)
            .child(div().child(g))
            .child(div().child(String(members.length))),
        );
        members.forEach((it, i) => card.child(this.item(it, t, i > 0)));
      }
    }
    root.child(card);

    // --- Notifications: what the Overseer flagged.
    root.child(
      h_flex()
        .mt(px(8))
        .px(px(8))
        .gap(px(6))
        .items_center()
        .text_size(px(size.small))
        .text_color(tok.muted)
        .child(div().child("Notifications"))
        .child(div().child(String(unread)))
        .child(div().flex_1())
        .children(
          flags.length
            ? [
                div()
                  .id("mark-all-read")
                  .cursor_pointer()
                  .hover((el) => el.text_color(tok.text))
                  .on_click((_, cx) => {
                    localStorage.setItem("comingin.read", String(Math.max(...flags.map((l) => l.n))));
                    cx.notify();
                  })
                  .child("Mark all read"),
              ]
            : [],
        ),
    );
    if (!flags.length) root.child(div().px(px(8)).text_size(px(size.small)).text_color(tok.muted).child("No notifications yet."));
    for (const l of flags.slice(0, 12)) {
      const fresh = l.n > readUpTo;
      root.child(
        h_flex()
          .id(`note-${l.n}`)
          .h(px(32))
          .px(px(8))
          .gap(px(10))
          .items_center()
          .rounded(px(t.radius.control))
          .hover((el) => el.bg(tok.raised))
          .child(div().flex_none().size(px(6)).rounded(px(3)).bg(fresh ? tok.accent : tok.hairlineStrong))
          .child(div().flex_1().min_w(0).truncate().text_color(fresh ? tok.text : tok.muted).child(l.text))
          .child(div().flex_none().text_size(px(size.small)).text_color(tok.muted).child(ago(l.atMs))),
      );
    }
    return root;
  }

  // One waiting item: its badge, task, age, what it asks, and its answers.
  item(it, t, ruled) {
    const tok = t.tokens;
    const size = t.text;
    const [, badge] = KINDS[it.kind] ?? ["Other", it.kind];
    const lit = this.lit.has(it.item);
    const about = it.project && it.task ? task(it.project, it.task) : null;
    const top = h_flex().gap(px(8)).items_center().text_size(px(size.small)).text_color(tok.muted);
    top.child(
      div()
        .flex_none()
        .px(px(8))
        .h(px(20))
        .flex()
        .items_center()
        .rounded(px(10))
        .bg(t.tones.signal.soft)
        .text_color(t.tones.signal.ink)
        .child(it.gateType === "tool-approval" ? "approval" : badge),
    );
    if (it.task) {
      top.child(
        div()
          .id(`open-${it.item}`)
          .flex_none()
          .cursor_pointer()
          .hover((el) => el.text_color(tok.text))
          .on_click(() => (it.run ? run("run.open", { run: it.run }) : run("task.open", { project: it.project, id: it.task })))
          .child(`› ${it.task}`),
      );
    }
    top.child(div().flex_1()).child(div().flex_none().child(ago(it.atMs)));
    const buttons = h_flex().gap(px(8)).flex_wrap();
    it.choices.forEach((choice, i) =>
      buttons.child(
        chip(`answer-${it.item}-${choice}`, sentence(choice), i === 0, t, () => {
          if (choice === "reply") run("panel.show", { mod: "overseer", args: { reply: it } });
          else run("overseer.answer", { item: it.item, choice });
        }),
      ),
    );
    const el = v_flex()
      .id(`item-${it.item}`)
      .px(px(12))
      .py(px(10))
      .gap(px(6))
      .bg(lit ? t.tones.signal.soft : tok.panel);
    if (ruled) el.border_t_1().border_color(tok.hairline);
    return el
      .child(top)
      .children(about?.fields?.title ? [div().text_size(px(size.small)).text_color(tok.muted).truncate().child(about.fields.title)] : [])
      .child(div().line_height(1.45).child(whatOf(it)))
      .child(buttons);
  }
}

// A column's heading bar: its name, a count, and the fold marks.
function head(title, n, t) {
  const tok = t.tokens;
  return h_flex()
    .flex_none()
    .h(px(34))
    .px(px(8))
    .gap(px(8))
    .items_center()
    .rounded(px(t.radius.control))
    .bg(tok.raised)
    .child(div().font_weight(500).child(title))
    .child(div().text_color(tok.muted).child(String(n)))
    .child(div().flex_1())
    .child(div().text_size(px(t.text.small)).text_color(tok.muted).child("›››"));
}

// An answer: a rounded chip, the first one in the accent.
function chip(id, label, primary, t, onClick) {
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

// What a waiting item asks, in plain words: the agent's question or the
// tool it wants, else what the core says to do.
function whatOf(it) {
  if (it.asked?.tool) return `Wants to use ${it.asked.tool}: ${it.asked.text}`;
  if (it.asked?.text) return it.asked.text;
  return it.todo;
}

// A choice as a button reads it: `approve-session` is "Approve session".
function sentence(choice) {
  const s = String(choice).replace(/[-_]/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// How long ago, in few words: `just now`, `5m ago`, `3h ago`, `81d ago`.
function ago(ms) {
  if (!ms) return "";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
