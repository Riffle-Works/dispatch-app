// The feed's messages, applied once per frame. An import sends thousands of
// task events in a burst; each used to replace the store and wake every
// subscriber. Now the lists merge into one change and the events wait beside
// it, and both go out together on the next frame. Plain functions, so
// `batch.test.mjs` runs them with node.

export type Lists = Record<string, unknown[] | undefined>;
export type ListsMsg = { seq: number; lists: Lists; whole?: boolean };

export interface Batch<E> {
  /** A `core://lists` message: merged into what waits. */
  lists(msg: ListsMsg): void;
  /** A `core://event` message: kept, in order, for the same flush. */
  event(e: E): void;
  /** Drops what waits at or before `seq`: a snapshot taken then has it. */
  drop(seq: number): void;
  /** Applies what waits now, if anything. */
  flush(): void;
}

/** What waits for the next frame, and how to apply it.
 *  `apply` gets the merged lists (or null when only events wait), whether
 *  they replace the store's lists whole, and the events, oldest first.
 *  `later` runs its argument once, soon (the next frame). */
export function createBatch<E>(
  apply: (lists: ListsMsg | null, events: E[]) => void,
  later: (run: () => void) => void
): Batch<E> {
  let lists: ListsMsg | null = null;
  let events: E[] = [];
  let asked = false;

  const flush = () => {
    asked = false;
    if (!lists && !events.length) return;
    const l = lists;
    const e = events;
    lists = null;
    events = [];
    apply(l, e);
  };
  const ask = () => {
    if (asked) return;
    asked = true;
    later(flush);
  };

  return {
    lists(msg) {
      // A whole snapshot replaces whatever partial lists waited.
      if (msg.whole || !lists) lists = { seq: msg.seq, lists: { ...msg.lists }, whole: !!msg.whole };
      else lists = { seq: msg.seq, lists: { ...lists.lists, ...msg.lists }, whole: lists.whole };
      ask();
    },
    event(e) {
      events.push(e);
      ask();
    },
    drop(seq) {
      if (lists && lists.seq <= seq) lists = null;
    },
    flush,
  };
}

/** Runs `f` on the next frame, or after `ms` when frames stop (a hidden
 *  window gets none), whichever comes first. Once. */
export function nextFrame(f: () => void, ms = 100) {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (raf !== null) cancelAnimationFrame(raf);
    f();
  };
  const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : null;
  const timer = setTimeout(run, ms);
}
