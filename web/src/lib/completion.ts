// Whether a run's agent is done, by its own word (`run.completion`), as the
// app says it. Nothing merges before it is: the core refuses, and offers no
// Merge. Relative imports only, so `node --test` runs it.

export interface Completion {
  /** What its agent last said. */
  stated?: { done: boolean; left?: string | null } | null;
  /** The jobs it waits on between turns. */
  waiting?: readonly unknown[];
  /** Set when it stopped for a decision. */
  hold?: { kind: string; why: string } | null;
}
type RunLike = { state: string; completion?: Completion | null };

/** What to say in place of a run's state while its agent is not done; null
 *  when the state says it all. */
export function notDoneLabel(r: RunLike): string | null {
  const c = r.completion;
  if (r.state === 'checks-failed' && c?.hold) return c.hold.kind === 'unconfirmed' ? 'Not confirmed' : 'Not finished';
  if ((r.state === 'working' || r.state === 'fixing') && c?.waiting?.length) return 'Waiting on a job';
  return null;
}

/** Run states nothing comes after. */
export const RUN_OVER: ReadonlySet<string> = new Set(['landed', 'merged', 'closed', 'failed', 'stopped', 'canceled', 'dropped']);

/** What its agent says is left, while the run can still go on. */
export const leftOf = (r: RunLike): string | null =>
  RUN_OVER.has(r.state) || r.completion?.stated?.done !== false ? null : (r.completion.stated.left?.trim() || null);
