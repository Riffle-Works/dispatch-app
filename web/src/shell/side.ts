// When the right column shows, pure for `node --test`: the person's own choice
// when they made one, else by itself once something waits in it. Where the
// window has no room for it, it opens over the view instead, only when asked.

/** Shown or hidden by the person; null until they choose. */
export type SideChoice = 'shown' | 'hidden' | null;

/** The least width, px, a view keeps beside the column. */
export const VIEW_MIN = 440;

/** The saved choice. Up to 1.0.36 only `old` was kept, and '1' (hidden) was
 *  written for everyone, so just its '0' was somebody's choice. */
export function savedChoice(now: string | null, old: string | null): SideChoice {
  if (now === 'shown' || now === 'hidden') return now;
  return old === '0' ? 'shown' : null;
}

/** Whether a view `main` px wide has no room for a column of `column` px; not before it is measured. */
export const tight = (main: number, column: number) => main > 0 && main - column < VIEW_MIN;

/** Whether the column shows. `waited`: something has waited in it since launch. */
export function sideShown(s: { choice: SideChoice; waited: boolean; tight: boolean; over: boolean }): boolean {
  if (s.tight) return s.over;
  return s.choice === null ? s.waited : s.choice === 'shown';
}
