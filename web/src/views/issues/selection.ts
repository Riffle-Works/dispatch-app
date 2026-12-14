// The issue list's multi-select, as Linear does it: ⌘-click or `x` toggles a
// row, Shift-click adds the range from the last row toggled, Esc clears.
// Pure (no imports), so `node --test` runs selection.test.mjs.

export interface Selection {
  /** Selected rows, by `uid` (`project/id`). */
  ids: ReadonlySet<string>;
  /** The row a Shift-click's range starts from: the last one toggled. */
  anchor: string | null;
}

export const EMPTY: Selection = { ids: new Set(), anchor: null };

/** Flips one row and makes it the anchor. */
export function toggle(sel: Selection, id: string): Selection {
  const ids = new Set(sel.ids);
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  return { ids, anchor: id };
}

/**
 * Adds every row from the anchor to `id`, in the order the rows show, and
 * keeps the anchor (so a second Shift-click re-aims from the same row). With
 * no anchor, or an anchor no longer shown, it toggles `id` alone.
 */
export function selectRange(sel: Selection, order: readonly string[], id: string): Selection {
  const from = sel.anchor === null ? -1 : order.indexOf(sel.anchor);
  const to = order.indexOf(id);
  if (from < 0 || to < 0) return toggle(sel, id);
  const ids = new Set(sel.ids);
  for (let i = Math.min(from, to); i <= Math.max(from, to); i++) ids.add(order[i]);
  return { ids, anchor: sel.anchor };
}

/** Selects every row of `ids` (`on`), or clears them; the anchor stays. */
export function setMany(sel: Selection, ids: readonly string[], on: boolean): Selection {
  const next = new Set(sel.ids);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return { ids: next, anchor: sel.anchor };
}

/** Whether all, some or none of `ids` are selected. */
export function howMany(sel: Selection, ids: readonly string[]): 'all' | 'some' | 'none' {
  let n = 0;
  for (const id of ids) if (sel.ids.has(id)) n++;
  return n === 0 ? 'none' : n === ids.length ? 'all' : 'some';
}

/** Drops rows the answer no longer has; the same object when nothing went. */
export function prune(sel: Selection, present: ReadonlySet<string>): Selection {
  let gone = false;
  for (const id of sel.ids) if (!present.has(id)) gone = true;
  if (!gone) return sel;
  const ids = new Set([...sel.ids].filter((id) => present.has(id)));
  return { ids, anchor: sel.anchor !== null && present.has(sel.anchor) ? sel.anchor : null };
}

/** What a click on a row does: toggle (⌘/Ctrl), range (Shift), or open it. */
export function clickIntent(e: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }): 'toggle' | 'range' | 'open' {
  if (e.shiftKey) return 'range';
  if (e.metaKey || e.ctrlKey) return 'toggle';
  return 'open';
}

interface OrderSection {
  key: string | null;
  rows: readonly { task: { project: string; id: string } }[];
  subs: readonly OrderSection[];
}

const rowId = (r: { task: { project: string; id: string } }) => `${r.task.project}/${r.task.id}`;

/**
 * Every shown row's uid, top to bottom, for Shift-click ranges. The list
 * goes group by group, skipping folded groups and sub-groups (`g:<key>`,
 * `g:<key>/<sub>`, as IssueList folds them). The board goes lane by lane
 * (skipping folded `lane:<key>` ones), each lane column by column.
 */
export function visibleOrder(sections: readonly OrderSection[], folded: ReadonlySet<string>, board: boolean): string[] {
  const out: string[] = [];
  if (!board) {
    for (const s of sections) {
      const gid = `g:${s.key ?? ''}`;
      if (folded.has(gid)) continue;
      if (!s.subs.length) for (const r of s.rows) out.push(rowId(r));
      for (const sub of s.subs) if (!folded.has(`${gid}/${sub.key ?? ''}`)) for (const r of sub.rows) out.push(rowId(r));
    }
    return out;
  }
  const lanes: (string | null)[] = [];
  for (const s of sections) for (const sub of s.subs) if (!lanes.includes(sub.key)) lanes.push(sub.key);
  if (!lanes.length) {
    for (const s of sections) for (const r of s.rows) out.push(rowId(r));
    return out;
  }
  // No value last, as the board draws its lanes.
  const ordered = [...lanes.filter((k) => k !== null), ...lanes.filter((k) => k === null)];
  for (const lane of ordered) {
    if (folded.has(`lane:${lane ?? ''}`)) continue;
    for (const s of sections) for (const r of s.subs.find((x) => x.key === lane)?.rows ?? []) out.push(rowId(r));
  }
  return out;
}
