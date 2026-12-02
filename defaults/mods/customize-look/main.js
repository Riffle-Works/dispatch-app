// Look: the theme and the layout, picked by sight. Each theme is a card of
// its own colours (from `files()`); a click switches to it
// (`settings.set theme`) and the whole window follows, this area too. Each
// layout is drawn small from its own file; a click makes it the one work
// goes back to (`layout.use`, which in Customize changes only the setting).
// Zoom is here too. Anything else about the look, ask the agent.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { files, app, settings, theme, px, run, Mark } from "dispatch";
import { chip, link, whose } from "./ui.js";

// How wide a layout's picture is, in points, and the window it stands for.
const THUMB = 196;
const WINDOW = 1280;

export default class CustomizeLook extends View {
  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const f = files();
    const s = settings();
    const root = v_flex().size_full().bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    root.child(
      h_flex()
        .flex_none()
        .h(px(46))
        .px(px(16))
        .items_center()
        .border_b_1()
        .border_color(tok.hairline)
        .child(div().flex_1().font_weight(600).child("Look"))
        .child(link("look-ask", "Ask the agent for a theme of your own", () => run("panel.show", { mod: "customize", args: { draft: "Make me a theme of my own, based on dark, that feels " } }), { accent: true })),
    );
    if (!f) return root;
    const page = v_flex().id("look-page").flex_1().min_h(0).overflow_y_scroll().px(px(24)).py(px(18)).gap(px(26));

    // --- Themes.
    const themes = h_flex().gap(px(12)).flex_wrap();
    for (const th of f.themes) themes.child(this.themeCard(t, th, th.name === t.name));
    page.child(this.section(t, "Theme", "The whole window follows at once.", themes));

    // --- Layouts.
    const work = app().workLayout ?? s.layout;
    const layouts = h_flex().gap(px(12)).flex_wrap();
    for (const l of f.layouts.filter((l) => l.name !== "customize")) layouts.child(this.layoutCard(t, l, l.name === work));
    page.child(this.section(t, "Layout", "Picked here, it is the one you go back to work in.", layouts));

    // --- Zoom.
    page.child(
      this.section(
        t,
        "Size",
        `Everything at ${Math.round((s.zoom ?? 1) * 100)}%.`,
        h_flex()
          .gap(px(6))
          .child(chip("look-zoom-out", "Smaller", () => run("zoom.out"), { small: true }))
          .child(chip("look-zoom-reset", "As shipped", () => run("zoom.reset"), { small: true }))
          .child(chip("look-zoom-in", "Bigger", () => run("zoom.in"), { small: true })),
      ),
    );
    return root.child(page);
  }

  section(t, title, about, body) {
    return v_flex()
      .gap(px(10))
      .child(
        h_flex()
          .gap(px(10))
          .items_end()
          .child(div().text_size(px(t.text.title)).font_weight(600).child(title))
          .child(div().text_size(px(t.text.small)).text_color(t.tokens.muted).child(about)),
      )
      .child(body);
  }

  // A theme as a small window in its own colours.
  themeCard(t, th, on) {
    const tok = t.tokens;
    const sw = th.swatch;
    const card = v_flex()
      .id(`look-theme-${th.name}`)
      .relative()
      .w(px(THUMB))
      .gap(px(8))
      .p(px(8))
      .rounded(px(t.radius.panel))
      .border_1()
      .border_color(on ? tok.accent : tok.hairline)
      .cursor_pointer()
      .hover((el) => el.bg(tok.raised))
      .on_click(() => (th.error ? null : run("settings.set", { path: "theme", value: th.name })));
    if (sw) {
      card.child(
        h_flex()
          .h(px(84))
          .rounded(px(6))
          .overflow_hidden()
          .border_1()
          .border_color(sw.hairline)
          .bg(sw.base)
          .child(v_flex().w(px(44)).h_full().p(px(6)).gap(px(4)).child(div().h(px(5)).w(px(22)).rounded(px(2)).bg(sw.accent)).child(div().h(px(4)).w(px(28)).rounded(px(2)).bg(sw.muted)).child(div().h(px(4)).w(px(24)).rounded(px(2)).bg(sw.muted)))
          .child(
            v_flex()
              .flex_1()
              .h_full()
              .m(px(4))
              .p(px(6))
              .gap(px(5))
              .rounded(px(4))
              .bg(sw.panel)
              .child(div().h(px(5)).w(px(60)).rounded(px(2)).bg(sw.text))
              .child(div().h(px(4)).w(px(90)).rounded(px(2)).bg(sw.muted))
              .child(
                h_flex()
                  .gap(px(4))
                  .pt(px(4))
                  .child(div().size(px(9)).rounded(px(5)).bg(sw.signal))
                  .child(div().size(px(9)).rounded(px(5)).bg(sw.working))
                  .child(div().size(px(9)).rounded(px(5)).bg(sw.done))
                  .child(div().size(px(9)).rounded(px(5)).bg(sw.failure))
                  .child(div().flex_1())
                  .child(div().h(px(12)).w(px(26)).rounded(px(3)).bg(sw.accent)),
              ),
          ),
      );
    }
    card.child(
      h_flex()
        .gap(px(6))
        .items_center()
        .child(div().flex_1().min_w(0).truncate().font_weight(on ? 600 : 500).child(th.name))
        .child(on ? div().text_size(px(11)).text_color(tok.accentInk).child("in use") : div()),
    );
    card.child(h_flex().child(whose(th)));
    if (th.error) card.child(div().text_size(px(11)).text_color(t.tones.failure.ink).line_height(1.4).child(`Does not load: ${th.error}`));
    return card.child(Mark.new(`look-theme-${th.name}`));
  }

  // A layout drawn small from its own tree, its name and what it is for.
  layoutCard(t, l, on) {
    const tok = t.tokens;
    const card = v_flex()
      .id(`look-layout-${l.name}`)
      .relative()
      .w(px(THUMB))
      .gap(px(6))
      .p(px(8))
      .rounded(px(t.radius.panel))
      .border_1()
      .border_color(on ? tok.accent : tok.hairline)
      .cursor_pointer()
      .hover((el) => el.bg(tok.raised))
      .on_click(() => (l.error ? null : run("layout.use", { name: l.name })));
    card.child(
      div()
        .h(px(96))
        .flex()
        .p(px(3))
        .rounded(px(6))
        .bg(tok.base)
        .border_1()
        .border_color(tok.hairline)
        .child(l.root ? this.node(t, l.root, true) : div()),
    );
    card.child(
      h_flex()
        .gap(px(6))
        .items_center()
        .child(div().flex_1().min_w(0).truncate().font_weight(on ? 600 : 500).child(l.name))
        .child(on ? div().text_size(px(11)).text_color(tok.accentInk).child("for work") : div())
        .child(whose(l)),
    );
    if (l.about) card.child(div().text_size(px(11)).text_color(tok.muted).line_height(1.4).child(String(l.about).split(/(?<=\.)\s/)[0]));
    if (l.error) card.child(div().text_size(px(11)).text_color(t.tones.failure.ink).line_height(1.4).child(`Does not load: ${l.error}`));
    return card.child(Mark.new(`look-layout-${l.name}`));
  }

  // One node of a layout's tree, as boxes: rows and columns of mods, a
  // stack as its first mod with a count of the rest.
  node(t, n, row) {
    const tok = t.tokens;
    const scale = (THUMB - 24) / WINDOW;
    let el = n.row ? h_flex().items_stretch().gap(px(2)) : n.column ? v_flex().gap(px(2)) : div();
    if (n.width) el = el.flex_none().w(px(Math.max(10, n.width * scale)));
    else if (n.height) el = el.flex_none().h(px(Math.max(6, n.height * scale * 1.4)));
    else el = el.flex_1();
    el = el.min_w(0).min_h(0);
    if (n.row || n.column) return el.children((n.row ?? n.column).map((c) => this.node(t, c, !!n.row)));
    const name = n.mod ?? (Array.isArray(n.stack) ? n.stack[0] : "?");
    const more = Array.isArray(n.stack) && n.stack.length > 1 ? ` +${n.stack.length - 1}` : "";
    return el
      .rounded(px(3))
      .bg(n.stack ? tok.panel : tok.raised)
      .border_1()
      .border_color(n.with ? tok.hairline : tok.hairlineStrong)
      .overflow_hidden()
      .px(px(3))
      .text_size(px(9))
      .text_color(tok.muted)
      .child(div().truncate().child(`${name}${more}`));
  }
}
