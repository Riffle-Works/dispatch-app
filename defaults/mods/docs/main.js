// Docs: the project's docs (plans, specs, notes the agents and people
// write), newest first, on the left; the one picked, read-only, on the right.
// The box searches them (`doc.search`): titles count most, then headings,
// then text. Opened with `{project, doc, query}`.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { projects, list, core, args, theme, px, call, Mark } from "dispatch";
import { icon, ago, viewControls } from "./ui.js";

export default class Docs extends View {
  init(_props, cx) {
    this.cx = cx;
    this.doc = null; // the id of the doc open
    this.read = null; // its answer from `doc.get`
    this.hits = null; // search hits, or null for the whole list
    this.error = null;
    this.box = InputState.new({ placeholder: "Search docs" });
    this.box.on("submit", (_, cx) => this.search(this.box.value(), cx));
    this.box.on("change", (_, cx) => {
      if (!this.box.value().trim() && this.hits) {
        this.hits = null;
        cx.notify();
      }
    });
  }

  // The project shown: the one asked for, else the sidebar's, else the first.
  project() {
    const all = projects();
    const want = args("docs").project ?? localStorage.getItem("sidebar.project");
    return all.find((p) => p.id === want) ?? all[0] ?? null;
  }

  search(text, cx) {
    const q = String(text).trim();
    const p = this.project();
    if (!q || !p) {
      this.hits = null;
      cx.notify();
      return;
    }
    this.cx.spawn(async (cx) => {
      try {
        this.hits = (await call("doc.search", { project: p.id, query: q, includeArchived: false })).hits ?? [];
        this.error = null;
      } catch (e) {
        this.error = `Search failed: ${e}`;
      }
      cx.notify();
    });
  }

  // Opens a doc: reads its body once.
  openDoc(id) {
    const p = this.project();
    if (!p) return;
    this.doc = id;
    this.read = null;
    this.cx.spawn(async (cx) => {
      try {
        this.read = await call("doc.get", { project: p.id, doc: id });
        this.error = null;
      } catch (e) {
        this.error = `Could not read ${id}: ${e}`;
      }
      cx.notify();
    });
  }

  // Takes `{doc, query}` from `panel.show`, once per request.
  applyArgs() {
    const a = args("docs");
    const key = JSON.stringify(a);
    if (key === this.applied) return;
    this.applied = key;
    if (a.doc) this.openDoc(a.doc);
    if (a.query) {
      this.box.set_value(a.query);
      this.search(a.query, this.cx);
    }
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const root = v_flex().size_full().bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    if (core().state !== "connected") return root;
    this.applyArgs();
    const p = this.project();
    const docs = list("docs")
      .filter((d) => !p || d.project === p.id)
      .filter((d) => d.status !== "archived")
      .sort((a, b) => (b.updatedAtMs ?? 0) - (a.updatedAtMs ?? 0));

    root.child(
      h_flex()
        .flex_none()
        .h(px(46))
        .px(px(16))
        .gap(px(10))
        .items_center()
        .border_b_1()
        .border_color(tok.hairline)
        .child(div().font_weight(600).child("Docs"))
        .child(div().text_color(tok.muted).child(String(docs.length)))
        .child(div().flex_1())
        .child(
          h_flex()
            .id("docs-search")
            .relative()
            .w(px(240))
            .h(px(28))
            .px(px(8))
            .gap(px(6))
            .items_center()
            .rounded(px(t.radius.control))
            .border_1()
            .border_color(tok.hairlineStrong)
            .child(icon("search", 13, tok.muted))
            .child(div().flex_1().min_w(0).child(Input.new(this.box)))
            .child(Mark.new("docs-search")),
        )
        .child(viewControls("docs-")),
    );

    // --- The list, or the search's hits.
    const side = v_flex().id("docs-list").w(px(320)).flex_none().h_full().overflow_y_scroll().border_r_1().border_color(tok.hairline).py(px(8));
    const row = (id, title, sub, key) =>
      v_flex()
        .id(`doc-${key}`)
        .relative()
        .mx(px(8))
        .px(px(10))
        .py(px(8))
        .gap(px(2))
        .rounded(px(t.radius.control))
        .cursor_pointer()
        .bg(this.doc === id ? tok.raisedHover : tok.panel)
        .hover((el) => el.bg(tok.raised))
        .on_click(() => this.openDoc(id))
        .child(div().truncate().font_weight(500).child(title))
        .child(div().truncate().text_size(px(size.small)).text_color(tok.muted).child(sub))
        .child(Mark.new(`doc-${key}`));
    if (this.hits) {
      if (!this.hits.length) side.child(quiet("No doc has those words.", t));
      this.hits.forEach((h, i) => side.child(row(h.doc, h.title, h.heading ? `${h.heading} · ${h.snippet ?? ""}` : h.snippet ?? "", `hit-${i}`)));
    } else {
      if (!docs.length) side.child(quiet(p ? `${p.name} has no docs yet. Agents save plans and specs here as they work; \`dispatch-core doc create\` adds one.` : "Add a project to see its docs.", t));
      for (const d of docs) side.child(row(d.id, d.title, `${d.handle ?? d.slug} · ${d.status}${d.updatedAtMs ? ` · ${ago(d.updatedAtMs)}` : ""}`, d.id));
    }

    // --- The doc open.
    const body = v_flex().id("doc-body").flex_1().min_w(0).h_full().overflow_y_scroll().px(px(32)).py(px(24)).gap(px(8));
    if (this.error) body.child(div().text_color(t.tones.failure.ink).child(this.error));
    if (!this.doc) body.child(quiet("Pick a doc to read it.", t));
    else if (!this.read) body.child(quiet("Reading…", t));
    else {
      body.child(div().text_size(px(size.heading)).font_weight(600).child(this.read.title));
      body.child(div().text_size(px(size.small)).text_color(tok.muted).child(`${this.read.doc?.handle ?? this.doc} · revision ${this.read.rev ?? "proposed"}`));
      for (const el of markdown(this.read.text ?? "", t)) body.child(el);
    }
    return root.child(h_flex().flex_1().min_h(0).child(side).child(body));
  }
}

function quiet(text, t) {
  return div().px(px(16)).py(px(8)).text_size(px(t.text.small)).line_height(1.5).text_color(t.tokens.muted).child(text);
}

// A doc's Markdown as elements: headings, fenced code, list items and
// paragraphs. gpui-shell draws no Markdown, so this reads only those.
function markdown(text, t) {
  const tok = t.tokens;
  const out = [];
  let para = [];
  let code = null;
  const flush = () => {
    if (para.length) out.push(div().line_height(1.55).text_color(tok.textSoft).child(para.join(" ")));
    para = [];
  };
  for (const line of String(text).split("\n")) {
    if (code !== null) {
      if (line.startsWith("```")) {
        out.push(div().p(px(10)).rounded(px(t.radius.control)).bg(tok.base).border_1().border_color(tok.hairline).font_family(t.fonts.mono).text_size(px(t.text.small)).child(code.join("\n")));
        code = null;
      } else code.push(line);
      continue;
    }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (line.startsWith("```")) {
      flush();
      code = [];
    } else if (h) {
      flush();
      out.push(div().mt(px(10)).font_weight(600).text_size(px(h[1].length <= 2 ? t.text.title + 1 : t.text.body)).child(h[2]));
    } else if (/^\s*[-*]\s+/.test(line)) {
      flush();
      out.push(h_flex().gap(px(8)).items_start().child(div().text_color(tok.muted).child("•")).child(div().flex_1().line_height(1.55).text_color(tok.textSoft).child(line.replace(/^\s*[-*]\s+/, ""))));
    } else if (!line.trim()) flush();
    else para.push(line.trim());
  }
  if (code !== null) out.push(div().font_family(t.fonts.mono).child(code.join("\n")));
  flush();
  return out;
}
