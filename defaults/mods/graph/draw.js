// The Graph's drawn pieces that have no element of their own: colours mixed
// from the theme's tokens, line icons and status glyphs drawn as paths, and
// the dotted canvas.

import { div, PathBuilder } from "gpui-kit";
import { px } from "dispatch";

const hex = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const two = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");

// A colour at an opacity (0–1), as `#rrggbbaa`.
export function alpha(colour, a) {
  return `${colour.slice(0, 7)}${two(a * 255)}`;
}

// Two colours mixed, `t` of the way from `a` to `b`.
export function mix(a, b, t = 0.5) {
  const x = hex(a);
  const y = hex(b);
  return `#${x.map((v, i) => two(v + (y[i] - v) * t)).join("")}`;
}

// The chart's two trace colours: amber back through what a task waits on
// (the theme's signal) and teal forward through what it unblocks (between
// its working blue and its done green, as the old chart's teal sat).
export function traceColours(t) {
  return { up: t.tokens.signal, down: mix(t.tokens.working, t.tokens.done, 0.5) };
}

// A circle as a path, starting and ending on its right.
function circle(p, cx, cy, r) {
  return p.move_to(cx + r, cy).arc_to(r, r, 0, false, true, cx - r, cy).arc_to(r, r, 0, false, true, cx + r, cy);
}

// Line icons on a 24-point grid, the old toolbar's lucide set.
const ICONS = {
  plus: (p, c) => p.move_to(c(12), c(5)).line_to(c(12), c(19)).move_to(c(5), c(12)).line_to(c(19), c(12)),
  minus: (p, c) => p.move_to(c(5), c(12)).line_to(c(19), c(12)),
  fit: (p, c) =>
    p
      .move_to(c(8), c(3)).line_to(c(3), c(3)).line_to(c(3), c(8))
      .move_to(c(16), c(3)).line_to(c(21), c(3)).line_to(c(21), c(8))
      .move_to(c(3), c(16)).line_to(c(3), c(21)).line_to(c(8), c(21))
      .move_to(c(21), c(16)).line_to(c(21), c(21)).line_to(c(16), c(21)),
  search: (p, c) => circle(p, c(11), c(11), c(7)).move_to(c(20.5), c(20.5)).line_to(c(16), c(16)),
  sliders: (p, c) =>
    p
      .move_to(c(3), c(6)).line_to(c(21), c(6))
      .move_to(c(3), c(12)).line_to(c(21), c(12))
      .move_to(c(3), c(18)).line_to(c(21), c(18))
      .move_to(c(15), c(3.5)).line_to(c(15), c(8.5))
      .move_to(c(8), c(9.5)).line_to(c(8), c(14.5))
      .move_to(c(16), c(15.5)).line_to(c(16), c(20.5)),
  panel: (p, c) =>
    p
      .move_to(c(3.5), c(4)).line_to(c(20.5), c(4)).line_to(c(20.5), c(20)).line_to(c(3.5), c(20)).close()
      .move_to(c(15), c(4)).line_to(c(15), c(20)),
  help: (p, c) =>
    circle(p, c(12), c(12), c(9.5))
      .move_to(c(9.3), c(9.5))
      .cubic_bezier_to(c(14.6), c(10), c(9.5), c(6), c(15), c(6.5))
      .cubic_bezier_to(c(12), c(14), c(14.5), c(12), c(12), c(12.5))
      .move_to(c(12), c(16.6)).line_to(c(12), c(17.4)),
};

// A line icon, `size` points square, in a colour.
export function icon(name, size, colour) {
  const s = px(size);
  const c = (v) => (v * s) / 24;
  const path = ICONS[name](PathBuilder.stroke(Math.max(1, c(1.8))), c).build();
  return div().flex_none().relative().size(s).child(window.paint_path(path, colour).absolute().top(0).left(0).size(s));
}

// A task's status glyph, as the old chart's StatusIcon read: a ring in the
// state's tone, dashed for a draft, half filled while working, a dot inside
// for review, filled with a tick once landed.
export function statusGlyph(t, state, size = 12) {
  const tok = t.tokens;
  const s = px(size);
  const r = s / 2 - 1;
  const m = s / 2;
  const colour = {
    "need-you": tok.signal,
    failed: tok.failure,
    working: tok.working,
    landing: tok.working,
    review: tok.done,
    landed: tok.muted,
    ready: tok.textSoft,
  }[state] ?? tok.muted;
  const box = div().flex_none().relative().size(s);
  const layer = (path, fill) => window.paint_path(path, fill).absolute().top(0).left(0).size(s);
  if (state === "landed" || state === "review") {
    box.child(layer(circle(PathBuilder.fill(), m, m, r + 0.5).build(), colour));
    const tick = PathBuilder.stroke(Math.max(1, s / 9)).move_to(s * 0.3, s * 0.52).line_to(s * 0.44, s * 0.66).line_to(s * 0.7, s * 0.36).build();
    return box.child(layer(tick, tok.panel));
  }
  const ring = PathBuilder.stroke(Math.max(1, s / 10));
  if (state === "draft" || state === "blocked") ring.dash_array([s / 7, s / 9]);
  box.child(layer(circle(ring, m, m, r).build(), colour));
  if (state === "working" || state === "landing") {
    const half = PathBuilder.fill().move_to(m, m - r * 0.55).arc_to(r * 0.55, r * 0.55, 0, false, true, m, m + r * 0.55).close().build();
    box.child(layer(half, colour));
  }
  if (state === "need-you" || state === "failed") box.child(layer(circle(PathBuilder.fill(), m, m, r * 0.45).build(), colour));
  return box;
}

// The dotted canvas: a dot every 22 points across `w` by `h` pixels, fixed to
// the stage so it does not move with the chart, as the old stage's backdrop.
export function dots(w, h, colour) {
  const step = px(22);
  const d = Math.max(1, px(1.1));
  const p = PathBuilder.fill();
  for (let y = step / 2; y < h; y += step) {
    for (let x = step / 2; x < w; x += step) p.add_polygon([[x - d, y - d], [x + d, y - d], [x + d, y + d], [x - d, y + d]], true);
  }
  return window.paint_path(p.build(), colour).absolute().top(0).left(0).w(w).h(h);
}
