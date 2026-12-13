// How a run's log grows in the webview: the host sends the whole log once
// (`run_log`, or `core://runlog` with `entries` after a fresh read) and then
// each new entry alone. Pure, so `runlog.test.mjs` checks it.

export type LogEntry = { n?: number };

/** What `core://runlog` carries: a fresh read's whole log, or one new entry. */
export type RunLogMsg<E> = { run: string; entries?: E[] | null; entry?: E | null };

/** `base`, then the entries of `more` that come after its last one (by `n`).
 *  An entry and the read answering `run_log` can arrive in either order; this
 *  keeps each entry once and none lost. Entries without `n` are kept. */
export function mergeLog<E extends LogEntry>(base: E[], more: readonly E[]): E[] {
  let last = -1;
  for (let i = base.length - 1; i >= 0; i--) {
    const n = base[i].n;
    if (n !== undefined) {
      last = n;
      break;
    }
  }
  const after = more.filter((e) => e.n === undefined || e.n > last);
  return after.length ? [...base, ...after] : base;
}

/** The log after one `core://runlog` message; `log` is null until read. */
export function applyRunLog<E extends LogEntry>(log: E[] | null, msg: RunLogMsg<E>): E[] | null {
  if (msg.entries) return mergeLog(msg.entries, log ?? []);
  if (msg.entry) return mergeLog(log ?? [], [msg.entry]);
  return log;
}
