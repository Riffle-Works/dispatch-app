// Live: what changed in the app folder while the window is open, newest
// first, beside whatever Customize shows. The window reloads each file as it
// is saved (an agent's or anyone's); here each change says what it touched
// and whether that loads now (loaded, not loading and why, or saved but not
// on screen), with Undo (`app.undo`: every file back as it was) and Back to
// shipped (`app.revert`) for yours over a shipped one. All of it is
// `changes()` and `files()`.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { changes, files, theme, px, run } from "dispatch";
import { link, raw, clock, ago } from "./ui.js";

// How each state reads, and its tone.
const STATES = {
  loaded: ["Loaded", "done"],
  failed: ["Not loading", "failure"],
  saved: ["Saved; not on screen", "idle"],
  gone: ["Gone", "idle"],
};

// Each kind as words: "the board panel".
function what(c) {
  if (c.kind === "keys") return "Keys";
  if (c.kind === "settings") return "Settings";
  const word = { mod: "panel", theme: "theme", layout: "layout" }[c.kind] ?? c.kind;
  return `The ${c.name} ${word}`;
}

// Whether yours of this is over a shipped one, from `files()`.
function overShipped(f, c) {
  if (!f) return false;
  if (c.kind === "keys") return f.keys?.mine;
  if (c.kind === "settings") return f.settings?.mine;
  const list = { mod: f.mods, theme: f.themes, layout: f.layouts }[c.kind] ?? [];
  return list.some((e) => e.name === c.name && e.origin === "personal" && e.overrides);
}

export default class CustomizeLive extends View {
  init(_props, cx) {
    this.open = new Set(); // changes whose whole error is shown
    // Times read "just now", "2m ago": draw again now and then.
    this.ticker = cx.timer.every(20000, (acx) => acx.notify());
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const log = changes();
    const f = files();
    const root = v_flex().size_full().bg(tok.base).text_color(tok.text).text_size(px(size.body));
    root.child(
      h_flex()
        .flex_none()
        .h(px(46))
        .px(px(16))
        .gap(px(8))
        .items_center()
        .border_b_1()
        .border_color(tok.hairline)
        .child(div().flex_none().size(px(8)).rounded(px(4)).bg(t.tones.working.tone))
        .child(div().flex_1().font_weight(600).child("Live"))
        .child(div().text_size(px(size.small)).text_color(tok.muted).child(log.length ? `${log.length} change${log.length === 1 ? "" : "s"}` : "")),
    );
    const list = v_flex().id("live-list").flex_1().min_h(0).overflow_y_scroll().px(px(12)).py(px(10)).gap(px(8));
    if (!log.length) {
      list.child(
        div()
          .px(px(4))
          .py(px(8))
          .text_size(px(size.small))
          .text_color(tok.muted)
          .line_height(1.5)
          .child("Nothing has changed yet. As files in the app folder are saved, by the agent or by you, the window reloads them and each change shows here: what it touched, whether it loaded, and a way to undo it."),
      );
    }
    for (const c of log) list.child(this.change(t, c, f));
    return root.child(list);
  }

  // One change: when, what, how it stands, its files, and what to do.
  change(t, c, f) {
    const tok = t.tokens;
    const size = t.text;
    const [words, tone] = c.undone ? ["Undone", "idle"] : STATES[c.status?.state] ?? ["Saved", "idle"];
    const ink = t.tones[tone]?.ink ?? tok.muted;
    const card = v_flex()
      .id(`live-${c.n}`)
      .gap(px(6))
      .p(px(10))
      .rounded(px(t.radius.panel))
      .border_1()
      .border_color(!c.undone && c.status?.state === "failed" ? t.tones.failure.line : tok.hairline)
      .bg(tok.panel)
      .opacity(c.undone ? 0.6 : 1);
    card.child(
      h_flex()
        .gap(px(8))
        .items_center()
        .child(div().flex_1().min_w(0).truncate().font_weight(500).child(what(c)))
        .child(div().flex_none().text_size(px(11)).text_color(tok.muted).child(`${clock(c.atMs)} · ${ago(c.atMs)}`)),
    );
    card.child(
      h_flex()
        .gap(px(6))
        .items_center()
        .child(div().flex_none().size(px(7)).rounded(px(4)).bg(t.tones[tone]?.tone ?? tok.muted))
        .child(div().text_size(px(size.small)).text_color(ink).child(words))
        .children(c.by ? [div().text_size(px(size.small)).text_color(tok.muted).child(`· ${c.by}`)] : []),
    );
    const err = !c.undone && c.status?.error;
    if (err) {
      const first = String(err).split("\n").find((l) => l.trim() && !/^(Load|Render) failed/.test(l)) ?? String(err);
      card.child(
        v_flex()
          .id(`live-error-${c.n}`)
          .cursor_pointer()
          .on_click((_, cx) => {
            if (this.open.has(c.n)) this.open.delete(c.n);
            else this.open.add(c.n);
            cx.notify();
          })
          .child(div().text_size(px(size.small)).text_color(t.tones.failure.ink).line_height(1.4).child(first.trim()))
          .children(this.open.has(c.n) ? [raw(err)] : []),
      );
    }
    card.child(
      v_flex()
        .gap(px(1))
        .children(
          c.files.slice(0, 4).map((x) =>
            h_flex()
              .gap(px(6))
              .text_size(px(11))
              .child(div().flex_none().w(px(52)).text_color(tok.muted).child(x.how))
              .child(div().min_w(0).truncate().font_family(t.fonts.mono).text_color(tok.textSoft).child(x.path)),
          ),
        )
        .children(c.files.length > 4 ? [div().text_size(px(11)).text_color(tok.muted).child(`and ${c.files.length - 4} more`)] : []),
    );
    const actions = h_flex().gap(px(2)).items_center();
    if (c.undoable) actions.child(link(`live-undo-${c.n}`, "Undo", () => run("app.undo", { change: c.n }), { accent: true }));
    if (!c.undone && overShipped(f, c)) {
      actions.child(link(`live-revert-${c.n}`, "Back to shipped", () => run("app.revert", c.kind === "keys" || c.kind === "settings" ? { kind: c.kind } : { kind: c.kind, name: c.name })));
    }
    if (!c.undone && c.kind !== "keys" && c.kind !== "settings") {
      actions.child(link(`live-ask-${c.n}`, err ? "Ask the agent to fix it" : "Ask the agent", () => run("panel.show", { mod: "customize", args: { draft: err ? `The ${c.name} ${c.kind} does not load: ${String(err).split("\n").find((l) => l.trim() && !/^(Load|Render) failed/.test(l))?.trim() ?? ""}. Fix it.` : `In the ${c.name} ${c.kind}, ` } })));
    }
    return card.child(actions);
  }
}
