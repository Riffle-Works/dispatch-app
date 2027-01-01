// The session page's dock: which panes are open beside the transcript, which
// one is in front, kept per session. Pure, so `panes.test.mjs` runs on Node.

export const PANES = ['terminal', 'browser', 'simulator', 'sidechat', 'tasks'] as const;
export type PaneId = (typeof PANES)[number];

export type Dock = { open: PaneId[]; active: PaneId | null };
export const closed: Dock = { open: [], active: null };

/** Opens a pane in front, or, when it is already in front, closes it (a header toggle). */
export function toggle(d: Dock, p: PaneId): Dock {
  if (d.active === p) return close(d, p);
  return { open: d.open.includes(p) ? d.open : [...d.open, p], active: p };
}

/** Opens a pane in front, whatever is. */
export const front = (d: Dock, p: PaneId): Dock => ({ open: d.open.includes(p) ? d.open : [...d.open, p], active: p });

/** Adds a pane, in front only when none is: what an agent opens never covers
 *  what the person is looking at. */
export function present(d: Dock, p: PaneId): Dock {
  if (d.open.includes(p)) return d;
  return { open: [...d.open, p], active: d.active ?? p };
}

/** Closes a pane; the one beside it comes to the front. */
export function close(d: Dock, p: PaneId): Dock {
  const i = d.open.indexOf(p);
  if (i === -1) return d;
  const open = d.open.filter((x) => x !== p);
  const active = d.active !== p ? d.active : (open[Math.min(i, open.length - 1)] ?? null);
  return { open, active };
}

/** A stored dock, with anything unknown dropped. */
export function parse(raw: string | null): Dock {
  try {
    const v = JSON.parse(raw ?? '') as Partial<Dock>;
    const open = (Array.isArray(v.open) ? v.open : []).filter((p): p is PaneId =>
      (PANES as readonly string[]).includes(p)
    );
    const active = v.active && open.includes(v.active) ? v.active : (open.at(-1) ?? null);
    return { open: [...new Set(open)], active };
  } catch {
    return closed;
  }
}
