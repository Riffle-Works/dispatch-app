// Going out: the work on its way out. "Landing" lists runs with an open pull
// request, runs whose checks passed with no pull request yet, and runs whose
// checks failed, with "Merge all ready" (it merges every open pull request);
// "Working" lists the agents still at it. Click a run to open it. Beside the
// Overseer it is a column; the sidebar's "Landing" shows it in the middle.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { runs, task, core, theme, px, run, Mark } from "dispatch";
import { chip, head } from "./ui.js";

const LANDING = ["pr-open", "ready", "checks-failed"];
const WORKING = ["starting", "working", "checking", "reviewing", "fixing", "waiting"];

export default class GoingOut extends View {
  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const root = v_flex().id("going-out").size_full().overflow_y_scroll().px(px(24)).pt(px(14)).pb(px(16)).gap(px(4)).bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    if (core().state !== "connected") return root;
    const all = runs({}).sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0));
    const landing = all.filter((r) => LANDING.includes(r.state));
    const working = all.filter((r) => WORKING.includes(r.state));
    const open = landing.filter((r) => r.state === "pr-open");

    root.child(head("Going out", landing.length + working.length));

    // --- Landing.
    root.child(
      h_flex()
        .mt(px(6))
        .h(px(28))
        .gap(px(6))
        .items_center()
        .text_size(px(size.small))
        .text_color(tok.muted)
        .child(div().border_b_1().border_color(tok.hairlineStrong).child("Landing"))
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
            .text_color(open.length ? tok.textSoft : tok.muted)
            .hover((el) => el.bg(tok.raised).text_color(tok.text))
            .on_click(() => {
              for (const r of open) run("run.merge", { run: r.id });
            })
            .child(`Merge all ready (${open.length})`)
            .child(Mark.new("merge-all")),
        ),
    );
    if (!landing.length) root.child(note("Nothing is ready to land. Runs that pass their checks open a pull request and wait here.", t));
    for (const r of landing) root.child(this.row(r, t, true));

    // --- Working.
    if (working.length) {
      root.child(h_flex().mt(px(12)).h(px(28)).px(px(8)).items_center().text_size(px(size.small)).text_color(tok.muted).child("Working"));
      for (const r of working) root.child(this.row(r, t, false));
    }
    return root;
  }

  // One run: its state as a dot, its task's title, its id and pull request;
  // an open pull request offers Merge, a run with none offers to open one.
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
              .child(div().font_family(t.fonts.mono).child(r.id))
              .child(r.pr?.number ? div().child(`#${r.pr.number}`) : div()),
          ),
      );
    if (landing && r.state === "pr-open") {
      line.child(chip(`merge-${r.id}`, "Merge", () => run("run.merge", { run: r.id }), { small: true }));
    } else if (landing && r.state === "ready") {
      line.child(chip(`merge-${r.id}`, "Open pull request", () => run("run.merge", { run: r.id }), { small: true }));
    }
    return line;
  }
}

function note(s, t) {
  return div().py(px(4)).text_size(px(t.text.small)).text_color(t.tokens.muted).line_height(1.45).child(s);
}
