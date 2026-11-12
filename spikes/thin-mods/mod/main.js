// The sessions list on the thin layer. A mod is one function from data to a
// plain tree: { el: "col" | "row" | "text" | "dot", style, children, text, onClick }.
// Styles are a small fixed vocabulary the host maps to GPUI (see src/tree.rs).

const COLOR = { blocked: "#e5534b", working: "#d29922", done: "#57ab5a", idle: "#768390" };
const ORDER = { blocked: 0, done: 1, working: 2, idle: 3 };

const text = (text, style = {}) => ({ el: "text", text, style });

function render({ sessions }) {
  const list = [...sessions].sort((a, b) => (ORDER[a.status] ?? 9) - (ORDER[b.status] ?? 9) || a.id.localeCompare(b.id));
  return {
    el: "col",
    style: { p: 12, gap: 2, bg: "#1b1d22", color: "#d6d9df", size: 13, grow: true },
    children: [
      text(`SESSIONS (thin layer, ${list.length})`, { size: 11, color: "#768390" }),
      ...list.map((s) => ({
        el: "row",
        style: { gap: 8 },
        onClick: { command: "session.open", args: { id: s.id } },
        children: [
          { el: "dot", style: { bg: COLOR[s.status] ?? "#768390" } },
          text(s.label, { w: 90 }),
          text(s.agent, { w: 60, color: "#768390" }),
          text(s.status, { w: 70 }),
          text(`$${s.costUsd.toFixed(3)}`, { w: 70 }),
          text(s.lastLine, { color: "#9da7b3" }),
        ],
      })),
    ],
  };
}
