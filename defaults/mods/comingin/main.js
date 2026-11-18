// Coming in: what arrives for you, beside the Overseer. "Needs you" first,
// oldest first: each thing waiting on you (an agent's approval, a question,
// a run ready to merge or one that failed) with its answers as buttons,
// which answer it at once. Then the notifications: what the Overseer
// flagged, newest first, with "Mark all read" (the core keeps no read mark
// for flags, so what was read is kept here, in localStorage).
//
// Teammates' agents blocked waiting on you (their session's `waitingOn`
// names you) follow, as "Teammates waiting on you": the Overseer's items
// are this machine's only.
//
// Beside the Overseer it is a column; the sidebar's "Needs you" shows it in
// the middle on its own.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { overseer, sessions, app, core, theme, px, run, call } from "dispatch";
import { chip, head, icon, sentence, ago, needs, flagged, titleOf, teamOf, yourNames, waitsOnYou } from "./ui.js";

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
    this.offered = new Map(); // a question's own choices, by its message id
  }

  // A question's choices are on its message, not on the waiting item: read
  // them once, so each shows as a button that answers with it.
  choicesOf(it) {
    if (it.kind !== "question" || !it.item.startsWith("m-")) return [];
    if (!this.offered.has(it.item)) {
      this.offered.set(it.item, []);
      this.cx.spawn(async (cx) => {
        try {
          const th = await call("message.thread", { message: it.item });
          const m = (th.messages ?? []).find((x) => x.id === it.item);
          this.offered.set(it.item, m?.choices ?? []);
          cx.notify();
        } catch (_) {
          // Without the thread, Reply still answers it.
        }
      });
    }
    return this.offered.get(it.item);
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
    const root = v_flex().id("coming-in").size_full().overflow_y_scroll().px(px(24)).pt(px(14)).pb(px(16)).gap(px(10)).bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    if (core().state !== "connected") return root;
    const o = overseer();
    const items = [...o.items].sort((a, b) => a.atMs - b.atMs);
    this.pulse(items, t);
    const flags = o.lines.filter((l) => l.role === "report").reverse();
    const readUpTo = Number(localStorage.getItem("comingin.read") ?? 0);
    const unread = flags.filter((l) => l.n > readUpTo).length;
    const theirs = sessions().filter((s) => s.remote === true);
    // Ask who is on the team only once a teammate's agent is blocked.
    const names = theirs.some((s) => s.state === "blocked") ? yourNames(teamOf(this), app()?.person) : [];
    const waiting = theirs.filter((s) => waitsOnYou(s, names));

    root.child(head("Coming in", items.length + waiting.length + unread));

    // --- Needs you, grouped by what it is.
    const card = v_flex().id("needs-you").flex_none().rounded(px(t.radius.panel)).border_1().border_color(tok.hairline).overflow_hidden();
    card.child(
      h_flex()
        .id("needs-you-head")
        .h(px(30))
        .pr(px(12))
        .gap(px(8))
        .items_center()
        .cursor_pointer()
        .on_click((_, cx) => {
          this.folded = !this.folded;
          localStorage.setItem("comingin.folded", this.folded ? "1" : "0");
          cx.notify();
        })
        .child(div().flex_none().w(px(2)).h_full().bg(items.length ? t.tones.signal.tone : tok.hairline))
        .child(icon("diamond", 13, items.length ? t.tones.signal.tone : tok.muted))
        .child(icon(this.folded ? "right" : "down", 12, tok.muted))
        .child(div().font_weight(600).child(`Needs you · ${items.length}`))
        .child(div().min_w(0).truncate().text_size(px(size.small)).text_color(tok.muted).child("oldest first · this machine only")),
    );
    if (!this.folded) {
      if (!items.length && !waiting.length) {
        card.child(div().px(px(12)).pt(px(4)).pb(px(12)).text_size(px(size.small)).text_color(tok.muted).line_height(1.45).child("Nothing waits on you. Answers the agents need show up here."));
      }
      const groups = [...new Set(items.map((it) => (KINDS[it.kind] ?? ["Other"])[0]))];
      for (const g of groups) {
        const members = items.filter((it) => (KINDS[it.kind] ?? ["Other"])[0] === g);
        card.child(
          h_flex()
            .px(px(12))
            .pt(px(8))
            .pb(px(2))
            .gap(px(8))
            .text_size(px(size.small))
            .text_color(tok.textSoft)
            .child(div().child(g))
            .child(div().text_color(tok.muted).child(String(members.length))),
        );
        members.forEach((it, i) => card.child(this.item(it, t, i > 0)));
      }
      if (waiting.length) card.child(this.teammates(waiting, t));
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
      const f = flagged(l.text, items);
      root.child(
        h_flex()
          .id(`note-${l.n}`)
          .cursor_pointer()
          .on_click(() => f.open && run(f.open[0], f.open[1]))
          .h(px(32))
          .px(px(8))
          .gap(px(10))
          .items_center()
          .rounded(px(t.radius.control))
          .hover((el) => el.bg(tok.raised))
          .child(div().flex_none().size(px(6)).rounded(px(3)).bg(fresh ? tok.accent : tok.hairlineStrong))
          .child(div().flex_1().min_w(0).truncate().text_color(fresh ? tok.text : tok.muted).child(f.title ? `${f.title}: ${f.says.charAt(0).toLowerCase()}${f.says.slice(1)}` : f.says))
          .child(div().flex_none().text_size(px(size.small)).text_color(tok.muted).child(ago(l.atMs))),
      );
    }
    return root;
  }

  // Teammates' agents blocked on you: whose, on what, and a way to answer
  // (their core holds the agent, so the answer is a message to it).
  teammates(waiting, t) {
    const tok = t.tokens;
    const size = t.text;
    const out = v_flex().id("teammates-waiting");
    out.child(
      h_flex()
        .px(px(12))
        .pt(px(8))
        .pb(px(2))
        .gap(px(8))
        .text_size(px(size.small))
        .text_color(tok.textSoft)
        .child(div().child("Teammates waiting on you"))
        .child(div().text_color(tok.muted).child(String(waiting.length))),
    );
    waiting.forEach((s, i) => {
      const el = v_flex().id(`waiting-${s.id}`).mx(px(12)).py(px(10)).gap(px(8));
      if (i > 0) el.border_t_1().border_color(tok.hairline);
      const on = titleOf(s.task) ?? s.label;
      out.child(
        el
          .child(div().line_height(1.45).child(`${s.who ?? "A teammate"}'s agent is waiting on you${on ? ` on ${on}` : ""}`))
          .child(h_flex().gap(px(8)).text_size(px(size.small)).text_color(tok.muted).child(div().font_family(t.fonts.mono).child(s.client ?? "")).child(div().flex_1()).child(div().child(ago(s.startedAtMs))))
          .child(
            h_flex()
              .gap(px(6))
              .child(chip(`waiting-message-${s.id}`, "Message", () => run("panel.show", { mod: "team", args: { session: s.id } }), { small: true }))
              .children(s.run ? [chip(`waiting-follow-${s.id}`, "Follow", () => run("run.open", { run: s.run }), { small: true })] : []),
          ),
      );
    });
    return out;
  }

  // One waiting item: its badge, what it asks, its task and age, and its
  // answers.
  item(it, t, ruled) {
    const tok = t.tokens;
    const size = t.text;
    const [, badge] = KINDS[it.kind] ?? ["Other", it.kind];
    const lit = this.lit.has(it.item);
    const n = needs(it);
    const says = it.kind === "question" && it.asked?.text ? it.asked.text : n.says;
    const meta = h_flex().gap(px(8)).items_center().text_size(px(size.small)).text_color(tok.muted);
    if (it.task) {
      meta.child(
        div()
          .id(`open-${it.item}`)
          .flex_none()
          .cursor_pointer()
          .font_family(t.fonts.mono)
          .text_size(px(11))
          .hover((el) => el.text_color(tok.text))
          .on_click(() => n.open && run(n.open[0], n.open[1]))
          .child(`› ${it.task}`),
      );
    }
    meta.child(div().flex_1()).child(div().flex_none().child(ago(it.atMs)));
    const buttons = h_flex().gap(px(6)).flex_wrap();
    this.choicesOf(it).forEach((choice, i) =>
      buttons.child(
        chip(`choose-${it.item}-${i}`, choice, () => run("message.reply", { message: it.item, body: choice, choice }), { small: true }),
      ),
    );
    it.choices.forEach((choice) =>
      buttons.child(
        chip(
          `answer-${it.item}-${choice}`,
          sentence(choice),
          () => {
            if (choice === "reply") run("panel.show", { mod: "overseer", args: { reply: it } });
            else run("overseer.answer", { item: it.item, choice });
          },
          { small: true },
        ),
      ),
    );
    const el = v_flex()
      .id(`item-${it.item}`)
      .mx(px(12))
      .py(px(10))
      .gap(px(8))
      .bg(lit ? t.tones.signal.soft : tok.panel);
    if (ruled) el.border_t_1().border_color(tok.hairline);
    return el
      .child(
        h_flex().child(
          h_flex()
            .flex_none()
            .px(px(7))
            .h(px(20))
            .gap(px(6))
            .items_center()
            .rounded(px(t.radius.chip ?? 5))
            .border_1()
            .border_color(tok.hairlineStrong)
            .text_size(px(size.small))
            .child(div().size(px(6)).rounded(px(3)).bg(t.tones.signal.tone))
            .child(it.gateType === "tool-approval" ? "approval" : badge),
        ),
      )
      .child(div().line_height(1.45).text_color(tok.text).child(says))
      .child(meta)
      .child(buttons);
  }
}
