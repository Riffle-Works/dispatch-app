// What the sidebar and the Tasks page say about a busy Mac. The core holds
// new run starts while the machine is busy (`machine.status`); these words
// keep that from looking stuck. Pure, so it tests without the window.

/** The parts of `machine.status` (and its event) these words need. */
export interface MachineLike {
  busy: boolean;
  why?: string | null;
  waiting: number;
}

/** The sidebar's footer while the Mac is busy: a label and one line of why.
 *  Null while it is calm, so the footer shows nothing. */
export function busyNote(s: MachineLike | null): { label: string; why: string } | null {
  if (!s?.busy) return null;
  const label = s.waiting > 0 ? `Mac busy · ${s.waiting} waiting` : 'Mac busy';
  const cause = s.why?.trim() || 'it is short on room';
  return { label, why: `${cause[0].toUpperCase()}${cause.slice(1)}. New runs start once it calms.` };
}

/** Whether a run is held until the Mac has room: it has not started its
 *  agent, and the core's next step for it is to launch one. */
export function heldForMachine(r: { state: string; pending?: { do: string } | null }): boolean {
  return r.state === 'starting' && r.pending?.do === 'launch';
}

/** What a held run shows in place of how long it has worked. */
export const HELD_LABEL = 'Waiting — Mac busy';
