// The Hub (Get more, in Customize): panels, themes and layouts other people
// made, as dispatch.foo lists them after review. Preview downloads a mod at
// the exact commit it is pinned to and shows every file's code; only then
// does Install put it in the app folder. `dispatch-app hub` does the same from a terminal, for a
// person or an agent. Everything here is `hub()` and the `hub.*` commands.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { hub, app, theme, px, run } from "dispatch";
import { button, chip, link, viewControls } from "./ui.js";

// The kinds, in the order the filter offers them.
const KINDS = [
  ["all", "All"],
  ["panel", "Panels"],
  ["theme", "Themes"],
  ["layout", "Layouts"],
];

// The command that puts an installed mod to use.
function useIt(e) {
  if (e.kind === "panel") return () => run("panel.show", { mod: e.id });
  if (e.kind === "theme") return () => run("settings.set", { path: "theme", value: e.id });
  return () => run("layout.use", { name: e.id });
}

export default class Hub extends View {
  init(_props, cx) {
    this.cx = cx;
    this.kind = "all";
    this.asked = false;
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const h = hub();
    if (!this.asked && h.list === undefined && !h.busy) {
      this.asked = true;
      run("hub.refresh");
    }
    const root = v_flex().size_full().bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    root.child(
      h_flex()
        .flex_none()
        .h(px(46))
        .px(px(16))
        .gap(px(10))
        .items_center()
        .border_b_1()
        .border_color(tok.hairline)
        .child(div().flex_1().font_weight(600).child(app().area === "customize" ? "Get more from the hub" : "Hub"))
        .child(link("hub-refresh", "Refresh", () => run("hub.refresh")))
        .child(viewControls("hub-")),
    );
    const page = v_flex().id("hub-page").flex_1().min_h(0).overflow_y_scroll().px(px(24)).py(px(18)).gap(px(14));
    const note = (text, tone) => div().text_size(px(size.small)).line_height(1.45).text_color(tone ?? tok.muted).child(text);
    if (h.busy) page.child(note(`${h.busy}…`));
    if (h.error) page.child(note(h.error, t.tones.failure?.ink ?? tok.text));
    if (h.done) page.child(note(h.done, t.tones.done?.ink ?? tok.text));
    page.child(h.preview ? this.preview(h.preview, t) : this.list(h, t, note));
    return root.child(page);
  }

  // Every mod the hub lists, with Preview, or Use and Remove once installed.
  list(h, t, note) {
    const tok = t.tokens;
    const size = t.text;
    const out = v_flex().gap(px(10)).max_w(px(760));
    out.child(
      note(
        "Panels, themes and layouts other people made, listed on dispatch.foo/hub after review. A mod runs with the same access as the app's own panels, so read its code before you install it. Preview shows every file at the commit it is pinned to.",
      ),
    );
    out.child(h_flex().gap(px(6)).children(KINDS.map(([k, words]) => chip(`hub-kind-${k}`, words, () => ((this.kind = k), this.cx.notify()), { small: true, primary: this.kind === k }))));
    if (!h.list) return out;
    const shown = h.list.filter((e) => this.kind === "all" || e.kind === this.kind);
    if (!shown.length) out.child(note("Nothing here yet. Mods people submit show up once they are reviewed."));
    for (const e of shown) {
      const installed = !!e.installed;
      out.child(
        h_flex()
          .id(`hub-${e.id}`)
          .gap(px(16))
          .py(px(10))
          .items_center()
          .border_t_1()
          .border_color(tok.hairline)
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(px(2))
              .child(
                h_flex()
                  .gap(px(8))
                  .items_center()
                  .child(div().font_weight(500).child(e.name))
                  .child(div().text_size(px(11)).text_color(tok.muted).child(e.kind))
                  .children(installed ? [div().text_size(px(11)).text_color(t.tones.done?.ink ?? tok.text).child("installed")] : []),
              )
              .child(div().text_size(px(size.small)).text_color(tok.muted).line_height(1.45).child(`${e.summary} By ${e.author}.`)),
          )
          .child(
            h_flex()
              .flex_none()
              .gap(px(6))
              .children(
                installed
                  ? [link(`hub-use-${e.id}`, "Use", useIt(e)), link(`hub-remove-${e.id}`, "Remove", () => run("hub.remove", { id: e.id }))]
                  : [button(`hub-preview-${e.id}`, "Preview", () => run("hub.preview", { id: e.id }), { small: true })],
              ),
          ),
      );
    }
    return out;
  }

  // One mod before it is installed: where it comes from, where it goes, and
  // every file's code, then Install or Cancel.
  preview(p, t) {
    const tok = t.tokens;
    const size = t.text;
    const e = p.entry;
    const out = v_flex().gap(px(12)).max_w(px(860));
    out.child(h_flex().child(link("hub-back", "Back to the hub", () => run("hub.refresh"))));
    out.child(div().text_size(px(size.title)).font_weight(600).child(`${e.name}`));
    out.child(div().text_color(tok.textSoft).line_height(1.45).child(`${e.summary} A ${e.kind} by ${e.author}, from ${e.repo} at ${e.commit.slice(0, 7)}. It installs to ${p.place} in your app folder.`));
    out.child(
      div()
        .p(px(10))
        .rounded(px(t.radius.control))
        .border_1()
        .border_color(t.tones.signal?.tone ?? tok.hairlineStrong)
        .text_size(px(size.small))
        .line_height(1.45)
        .child("This code runs inside Dispatch with the same access as its own panels: your projects, your board and the commands the app can run. Install it only if you have read it and it does what it says."),
    );
    out.child(
      h_flex()
        .gap(px(8))
        .child(button("hub-install", `Install ${e.name}`, () => run("hub.install", { id: e.id, commit: e.commit }), { primary: true }))
        .child(link("hub-github", "View on GitHub", () => run("browser.open", { url: `https://github.com/${e.repo}/tree/${e.commit}/${e.path}` })))
        .child(link("hub-cancel", "Cancel", () => run("hub.refresh"))),
    );
    for (const f of p.files) {
      out.child(
        v_flex()
          .id(`hub-file-${f.path}`)
          .border_1()
          .border_color(tok.hairline)
          .rounded(px(t.radius.control))
          .child(
            h_flex()
              .px(px(10))
              .h(px(28))
              .items_center()
              .border_b_1()
              .border_color(tok.hairline)
              .text_size(px(size.small))
              .child(div().flex_1().font_family(t.fonts.mono).child(f.path))
              .child(div().text_color(tok.muted).child(`${f.size} bytes`)),
          )
          .child(
            div()
              .p(px(10))
              .font_family(t.fonts.mono)
              .text_size(px(size.small))
              .line_height(1.5)
              .text_color(tok.textSoft)
              .child(f.text ?? "(not shown: a picture, or too large to show)"),
          ),
      );
    }
    return out;
  }
}
