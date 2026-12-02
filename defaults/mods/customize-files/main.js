// What you can change: every mod, theme and layout in the app folder, and
// the keys and settings, each marked shipped or yours (and whether yours is
// laid over a shipped one), with why it does not load right where it is
// listed: the mod host's reason, the `.error` file beside it, or what the
// last `dispatch-app check` said. "Ask the agent" puts words about it in
// Change it with an agent; "Back to shipped" moves your copy aside
// (`app.revert`, undone from Live on the right). All of it is `files()`.

import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { files, app, theme, px, run } from "dispatch";
import { chip, link, whose, raw, ago } from "./ui.js";

// The filters along the top.
const SHOW = [
  ["all", "All"],
  ["yours", "Yours"],
  ["failing", "Not loading"],
];

// What the agent is told about each kind, before the person's own words.
const ASK = {
  mod: (n) => `In the ${n} panel (mods/${n}), `,
  theme: (n) => `In the ${n} theme (themes/${n}.json), `,
  layout: (n) => `In the ${n} layout (layouts/${n}.json), `,
  keys: () => "In keys.json, ",
};

// Whether the last `dispatch-app check` of a mod found it failing.
function failed(check) {
  return !!check && (check.loaded === false || check.drew === false);
}

export default class CustomizeFiles extends View {
  init(_props, cx) {
    this.show = localStorage.getItem("customize-files.show") ?? "all";
    this.open = new Set(); // rows whose whole error is shown
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const f = files();
    const root = v_flex().size_full().bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    const head = h_flex().flex_none().h(px(46)).px(px(16)).gap(px(6)).items_center().border_b_1().border_color(tok.hairline);
    head.child(div().flex_1().font_weight(600).child("What you can change"));
    for (const [k, words] of SHOW) {
      head.child(
        chip(
          `files-show-${k}`,
          words,
          (_, cx) => {
            this.show = k;
            localStorage.setItem("customize-files.show", k);
            cx.notify();
          },
          { small: true, primary: this.show === k },
        ),
      );
    }
    root.child(head);
    if (!f) return root.child(div().p(px(24)).text_color(tok.muted).child("Reading the app folder…"));

    const page = v_flex().id("files-page").flex_1().min_h(0).overflow_y_scroll().px(px(24)).py(px(16)).gap(px(22));
    const keep = (e) => (this.show === "yours" ? e.origin === "personal" : this.show === "failing" ? !!e.error || failed(e.check) : true);
    const shown = app().shown ?? [];
    const layout = app().workLayout;
    const themeName = t.name;

    page.child(
      this.section(t, "Panels", "Each panel is a mod: a folder in mods/ with a main.js.", f.mods.filter(keep), "mod", (e) => {
        const bits = [];
        if (shown.includes(e.name)) bits.push("on screen");
        else if (e.loaded) bits.push("loaded");
        if (e.check) bits.push(failed(e.check) ? `checked ${ago(e.check.atMs)}: it does not load` : `checked ${ago(e.check.atMs)}: it draws`);
        return bits;
      }),
    );
    page.child(
      this.section(t, "Themes", "Colours, type sizes and radii; yours in themes/ holds only what you change.", f.themes.filter(keep), "theme", (e) => [
        ...(e.name === themeName ? ["in use"] : []),
        ...(e.appearance ? [e.appearance] : []),
      ]),
    );
    page.child(
      this.section(t, "Layouts", "Which panel sits where.", f.layouts.filter((e) => e.name !== "customize").filter(keep), "layout", (e) => [
        ...(e.name === layout ? ["work uses it"] : []),
      ]),
    );
    page.child(this.keys(t, f));
    return root.child(page);
  }

  // A section of rows of one kind.
  section(t, title, about, list, kind, facts) {
    const tok = t.tokens;
    const size = t.text;
    const out = v_flex()
      .gap(px(0))
      .child(
        h_flex()
          .pb(px(6))
          .gap(px(10))
          .items_end()
          .child(div().text_size(px(size.title)).font_weight(600).child(title))
          .child(div().text_size(px(size.small)).text_color(tok.muted).child(about)),
      );
    if (!list.length) out.child(div().py(px(8)).border_t_1().border_color(tok.hairline).text_size(px(size.small)).text_color(tok.muted).child(this.show === "failing" ? "All of them load." : "None of your own yet."));
    for (const e of list) out.child(this.row(t, e, kind, facts(e)));
    return out;
  }

  // One mod, theme or layout: its name, whose it is, what is true of it,
  // its error, and what can be done.
  row(t, e, kind, facts) {
    const tok = t.tokens;
    const size = t.text;
    const key = `${kind}-${e.name}`;
    const error = e.error ?? (failed(e.check) ? e.check.error ?? "It loaded but did not draw." : null);
    const mine = e.origin === "personal";
    const actions = [link(`files-ask-${key}`, "Ask the agent", () => run("panel.show", { mod: "customize", args: { draft: ASK[kind](e.name) } }))];
    if (mine) actions.push(link(`files-revert-${key}`, e.overrides ? "Back to shipped" : "Remove", () => run("app.revert", { kind, name: e.name })));
    const row = v_flex()
      .id(`files-${key}`)
      .py(px(8))
      .gap(px(4))
      .border_t_1()
      .border_color(tok.hairline)
      .child(
        h_flex()
          .gap(px(10))
          .items_center()
          .child(div().flex_none().size(px(8)).rounded(px(4)).bg(error ? t.tones.failure.tone : mine ? tok.accent : tok.hairlineStrong))
          .child(div().flex_none().font_weight(500).child(e.name))
          .child(whose(e))
          .child(div().flex_1())
          .child(h_flex().flex_none().gap(px(2)).children(actions)),
      )
      .child(div().pl(px(18)).min_w(0).truncate().text_size(px(size.small)).text_color(tok.muted).child([...facts, e.path].join(" · ")));
    if (error) {
      const first = String(error).split("\n").find((l) => l.trim() && !/^(Load|Render) failed/.test(l)) ?? String(error);
      row.child(
        v_flex()
          .id(`files-error-${key}`)
          .pl(px(18))
          .cursor_pointer()
          .on_click((_, cx) => {
            if (this.open.has(key)) this.open.delete(key);
            else this.open.add(key);
            cx.notify();
          })
          .child(div().text_size(px(size.small)).text_color(t.tones.failure.ink).line_height(1.45).child(`Does not load: ${first.trim()}`))
          .children(this.open.has(key) ? [raw(error)] : [div().text_size(px(11)).text_color(tok.muted).child("The whole reason")]),
      );
    }
    return row;
  }

  // keys.json and settings.json: whether you have them, their errors, and
  // the keys bound now.
  keys(t, f) {
    const tok = t.tokens;
    const size = t.text;
    const out = v_flex().gap(px(0));
    out.child(
      h_flex()
        .pb(px(6))
        .gap(px(10))
        .items_end()
        .child(div().text_size(px(size.title)).font_weight(600).child("Keys and settings"))
        .child(div().text_size(px(size.small)).text_color(tok.muted).child("Laid over the shipped files key by key.")),
    );
    for (const [kind, file, v] of [
      ["keys", "keys.json", f.keys],
      ["settings", "settings.json", f.settings],
    ]) {
      if (this.show === "yours" && !v.mine) continue;
      if (this.show === "failing" && !v.error) continue;
      const e = { origin: v.mine ? "personal" : "shipped", overrides: v.mine };
      const actions = [];
      if (ASK[kind]) actions.push(link(`files-ask-${kind}`, "Ask the agent", () => run("panel.show", { mod: "customize", args: { draft: ASK[kind]() } })));
      if (v.mine) actions.push(link(`files-revert-${kind}`, "Back to shipped", () => run("app.revert", { kind })));
      const row = v_flex()
        .py(px(8))
        .gap(px(4))
        .border_t_1()
        .border_color(tok.hairline)
        .child(
          h_flex()
            .gap(px(10))
            .items_center()
            .child(div().flex_none().size(px(8)).rounded(px(4)).bg(v.error ? t.tones.failure.tone : v.mine ? tok.accent : tok.hairlineStrong))
            .child(div().flex_none().font_weight(500).child(file))
            .child(whose(e))
            .child(div().flex_1())
            .child(h_flex().flex_none().gap(px(2)).children(actions)),
        );
      if (v.error) row.child(div().pl(px(18)).text_size(px(size.small)).text_color(t.tones.failure.ink).child(`Does not load: ${v.error}`));
      if (kind === "keys" && this.show !== "failing") {
        const keysList = h_flex().pl(px(18)).gap(px(6)).flex_wrap();
        for (const b of v.bindings) {
          const what = b.command === "panel.show" ? `show ${b.args?.mod}` : b.command === "app.area" ? (b.args?.area ? `go to ${b.args.area}` : "Customize or work") : b.command;
          keysList.child(
            h_flex()
              .gap(px(6))
              .items_center()
              .h(px(22))
              .px(px(6))
              .rounded(px(t.radius.chip ?? 4))
              .bg(tok.raised)
              .text_size(px(11))
              .child(div().font_family(t.fonts.mono).text_color(tok.text).child(b.keys))
              .child(div().text_color(tok.muted).child(what)),
          );
        }
        row.child(keysList);
      }
      out.child(row);
    }
    return out;
  }
}
