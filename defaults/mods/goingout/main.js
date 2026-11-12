// Going out: the work on its way out. "Landing" lists the runs that are
// ready to merge (and those already queued or merging), with "Merge all
// ready"; "Working" lists the agents still at it. Click a run to open it.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { runs, task, core, theme, px, run, Mark } from "dispatch";

const LANDING = ["ready", "queued", "merging"];
const WORKING = ["starting", "working", "reviewing", "fixing", "verifying"];

export default class GoingOut extends View {
  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const root = v_flex().id("going-out").size_full().overflow_y_scroll().px(px(24)).pt(px(12)).pb(px(16)).gap(px(4)).bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    if (core().state !== "connected") return root;
    const all = runs({}).sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0));
    const landing = all.filter((r) => LANDING.includes(r.state));
    const working = all.filter((r) => WORKING.includes(r.state));
    const ready = landing.filter((r) => r.state === "ready");

    root.child(
      h_flex()
        .flex_none()
        .h(px(34))
        .px(px(8))
        .gap(px(8))
        .items_center()
        .rounded(px(t.radius.control))
        .bg(tok.raised)
        .child(div().font_weight(500).child("Going out"))
        .child(div().text_color(tok.muted).child(String(landing.length + working.length)))
        .child(div().flex_1())
        .child(div().text_size(px(size.small)).text_color(tok.muted).child("›››")),
    );

    // --- Landing.
    root.child(
      h_flex()
        .mt(px(8))
        .h(px(28))
        .px(px(8))
        .gap(px(6))
        .items_center()
        .text_size(px(size.small))
        .text_color(tok.muted)
        .child(div().child("Landing"))
        .child(div().flex_1())
        .child(
          div()
            .id("merge-all")
            .relative()
            .px(px(6))
            .h(px(24))
            .flex()
            .items_center()
            .rounded(px(t.radius.control))
            .cursor_pointer()
            .text_color(ready.length ? tok.textSoft : tok.muted)
            .hover((el) => el.bg(tok.raised).text_color(tok.text))
            .on_click(() => {
              for (const r of ready) run("run.merge", { run: r.id });
            })
            .child(`Merge all ready (${ready.length})`)
            .child(Mark.new("merge-all")),
        ),
    );
    if (!landing.length) root.child(note("Nothing is ready to land. Runs that pass review wait here for you to merge them.", t));
    for (const r of landing) root.child(this.row(r, t, true));

    // --- Working.
    if (working.length) {
      root.child(h_flex().mt(px(12)).h(px(28)).px(px(8)).items_center().text_size(px(size.small)).text_color(tok.muted).child("Working"));
      for (const r of working) root.child(this.row(r, t, false));
    }
    return root;
  }

  // One run: its state as a dot, its task's title, its id, and for a ready
  // one a Merge button.
  row(r, t, landing) {
    const tok = t.tokens;
    const size = t.text;
    const tone = t.tones[t.status[r.state] ?? "idle"];
    const title = task(r.project, r.task)?.fields?.title ?? r.task;
    const line = h_flex()
      .id(`run-${r.id}`)
      .min_h(px(40))
      .px(px(8))
      .gap(px(10))
      .items_center()
      .rounded(px(t.radius.control))
      .cursor_pointer()
      .hover((el) => el.bg(tok.raised))
      .on_click(() => run("run.open", { run: r.id }))
      .child(div().flex_none().size(px(8)).rounded(px(4)).bg(tone.tone))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .child(div().truncate().child(title))
          .child(
            h_flex()
              .gap(px(8))
              .text_size(px(size.small))
              .text_color(tok.muted)
              .child(div().text_color(tone.ink).child(r.state))
              .child(div().font_family(t.fonts.mono).child(r.id)),
          ),
      );
    if (landing && r.state === "ready") {
      line.child(
        div()
          .id(`merge-${r.id}`)
          .relative()
          .flex_none()
          .px(px(10))
          .h(px(24))
          .flex()
          .items_center()
          .rounded(px(12))
          .border_1()
          .border_color(tok.hairlineStrong)
          .bg(tok.raised)
          .text_size(px(size.small))
          .cursor_pointer()
          .hover((el) => el.bg(tok.raisedHover))
          .on_click(() => run("run.merge", { run: r.id }))
          .child("Merge")
          .child(Mark.new(`merge-${r.id}`)),
      );
    }
    return line;
  }
}

function note(s, t) {
  return div().px(px(8)).py(px(4)).text_size(px(t.text.small)).text_color(t.tokens.muted).line_height(1.45).child(s);
}
