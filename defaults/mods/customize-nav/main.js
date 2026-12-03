// Customize's rail. Customize is the area for changing the app itself,
// apart from work: its own layout (`layouts/customize.json`), gone into and
// left with `app.area` (cmd-shift-c), so the work layout stays as it was.
// A row per part of the area, with what needs a look counted, the app
// folder, and the way back to work.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { app, files, changes, theme, px, run, Mark } from "dispatch";
import { icon, badge, button } from "./ui.js";

// Each part: its row id, words, icon, the mod it shows, and what it is for.
const PARTS = [
  ["agent", "Change it with an agent", "sparkle", "customize", "Say what to change; Claude or Codex edits the files"],
  ["files", "What you can change", "folder", "customize-files", "Mods, themes, layouts and keys, yours and shipped"],
  ["look", "Look", "sun", "customize-look", "Theme and layout"],
  ["hub", "Get more", "plus", "hub", "Panels, themes and layouts others made"],
];

// How many things in the folder do not load now.
function broken(f) {
  if (!f) return 0;
  const n = (list) => (list ?? []).filter((e) => e.error).length;
  return n(f.mods) + n(f.layouts) + n(f.themes) + (f.keys?.error ? 1 : 0) + (f.settings?.error ? 1 : 0);
}

export default class CustomizeNav extends View {
  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const a = { shown: [], home: "", workLayout: "default", ...app() };
    const f = files();
    const root = v_flex().size_full().bg(tok.base).text_color(tok.text).text_size(px(size.body));

    // --- Where you are: a different place from work, and say so.
    root.child(
      h_flex()
        .flex_none()
        .h(px(48))
        .px(px(14))
        .gap(px(10))
        .items_center()
        .child(
          div()
            .flex_none()
            .size(px(26))
            .flex()
            .items_center()
            .justify_center()
            .rounded(px(t.radius.control))
            .bg(tok.accent)
            .text_color(tok.onAccent)
            .child(icon("sparkle", 15)),
        )
        .child(
          v_flex()
            .flex_1()
            .min_w(0)
            .child(div().font_weight(600).line_height(1.2).child("Customize"))
            .child(div().text_size(px(size.small)).text_color(tok.muted).truncate().line_height(1.2).child("Changing the app itself")),
        ),
    );

    // --- A row per part.
    const counts = { files: [broken(f), "failure"], hub: [0, null], agent: [0, null], look: [0, null] };
    const nav = v_flex().flex_none().px(px(8)).pt(px(6)).gap(px(2));
    for (const [id, label, glyph, mod, about] of PARTS) {
      const on = a.shown.includes(mod);
      const [n, tone] = counts[id];
      nav.child(
        h_flex()
          .id(`area-${id}`)
          .relative()
          .px(px(8))
          .py(px(7))
          .gap(px(10))
          .items_start()
          .rounded(px(t.radius.control))
          .cursor_pointer()
          .bg(on ? tok.raisedHover : tok.base)
          .hover((el) => el.bg(on ? tok.raisedHover : tok.raised))
          .on_click(() => run("panel.show", { mod }))
          .child(div().pt(px(1)).child(icon(glyph, 16, on ? tok.accentInk : tok.muted)))
          .child(
            v_flex()
              .flex_1()
              .min_w(0)
              .gap(px(1))
              .child(div().font_weight(on ? 500 : 450).text_color(on ? tok.text : tok.textSoft).child(label))
              .child(div().text_size(px(size.small)).text_color(tok.muted).line_height(1.35).child(about)),
          )
          .child(badge(n, tone))
          .child(Mark.new(`area-${id}`)),
      );
    }
    root.child(nav);

    // --- What changed lately, as a count, and failures first.
    const log = changes();
    const failing = log.filter((c) => !c.undone && c.status?.state === "failed").length;
    root.child(
      v_flex()
        .flex_none()
        .mx(px(16))
        .mt(px(18))
        .gap(px(4))
        .text_size(px(size.small))
        .text_color(tok.muted)
        .line_height(1.45)
        .child(div().font_weight(600).text_size(px(11)).child("LIVE"))
        .child(
          div().child(
            log.length
              ? `${log.length} change${log.length === 1 ? "" : "s"} since the window opened${failing ? `, ${failing} not loading` : ""}. They are on the right, with undo.`
              : "The window reloads each file as it is saved. What changes shows on the right, with undo.",
          ),
        ),
    );

    root.child(div().flex_1());

    // --- The folder, and back to work.
    const home = String(a.home).replace(/^\/(Users|home)\/[^/]+/, "~");
    root.child(
      v_flex()
        .flex_none()
        .border_t_1()
        .border_color(tok.hairline)
        .px(px(14))
        .py(px(12))
        .gap(px(10))
        .child(
          v_flex()
            .gap(px(2))
            .text_size(px(size.small))
            .child(div().text_color(tok.muted).child("The app folder"))
            .child(div().font_family(t.fonts.mono).text_color(tok.textSoft).truncate().child(home || "…")),
        )
        .child(
          h_flex()
            .gap(px(8))
            .items_center()
            .child(button("area-back", "Back to work", () => run("app.area", { area: "work" }), { primary: true }))
            .child(div().text_size(px(size.small)).text_color(tok.muted).child("cmd-shift-c")),
        ),
    );
    return root;
  }
}
