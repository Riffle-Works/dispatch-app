// Which of the project colours (`--project-color-1…8`, styles/tokens.css) each
// project has, pure for `node --test`. A project keeps its colour while others
// come and go, and no two share one until there are more than eight.

export const PROJECT_COLORS = 8;

/** Slots by project id: the saved ones kept, a new project given the first
 *  slot fewest have. Projects are taken oldest first. */
export function slotsOf(
  projects: readonly { id: string; addedAtMs?: unknown }[],
  saved: Readonly<Record<string, unknown>>
): Record<string, number> {
  const used = new Array<number>(PROJECT_COLORS).fill(0);
  const out: Record<string, number> = {};
  const valid = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= PROJECT_COLORS;
  for (const { id } of projects) {
    const slot = saved[id];
    if (!valid(slot)) continue;
    out[id] = slot;
    used[slot - 1]++;
  }
  const added = (p: { addedAtMs?: unknown }) => (typeof p.addedAtMs === 'number' ? p.addedAtMs : Infinity);
  const fresh = projects.filter((p) => !(p.id in out));
  fresh.sort((a, b) => (added(a) === added(b) ? (a.id < b.id ? -1 : 1) : added(a) - added(b)));
  for (const { id } of fresh) {
    const at = used.indexOf(Math.min(...used));
    out[id] = at + 1;
    used[at]++;
  }
  return out;
}
