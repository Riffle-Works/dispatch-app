// The feed's messages, applied once per frame. An import sends thousands of
// task events in a burst; each used to replace the store and wake every
// subscriber. Now what they changed merges into one change and the events wait
// beside it, and both go out together on the next frame. Plain functions, so
// `batch.test.mjs` runs them with node.
//
// The lists come whole once, then as edits by position (`model::page` makes
// them, and says how they are numbered), so an edit is only right on the very
// lists it was made for. When one was missed, the lists are read again.

export type Lists = Record<string, unknown[] | undefined>;
/** Every list as it stood at `seq`; `epoch` grows with each core snapshot. */
export type Whole = { epoch: number; seq: number; lists: Lists };
/** Put `item` at `at` (the length appends), or remove the elements at `gone`. */
export type Edit = { list: string; at: number; item: unknown } | { list: string; gone: number[] };
/** What `core://lists` carries. Edits fit lists that stand at `from` or later. */
export type ListsMsg =
  | (Whole & { whole: true })
  | { epoch: number; from: number; seq: number; edits: Edit[]; whole?: false };

export interface Batch<E> {
  /** A `core://lists` message: kept, in order, for the next flush. */
  lists(msg: ListsMsg): void;
  /** A `core://event` message: kept, in order, for the same flush. */
  event(e: E): void;
  /** The lists as the host had them when asked. Shown at once. */
  snapshot(now: Whole): void;
  /** The host did not answer `reread`: ask again when it next speaks. */
  unread(): void;
  /** Applies what waits now, if anything. */
  flush(): void;
}

type Place = { epoch: number; seq: number };
const after = (a: Place, b: Place) => a.epoch > b.epoch || (a.epoch === b.epoch && a.seq > b.seq);

/** What waits for the next frame, and how to apply it.
 *  `apply` gets all the lists (or null when only events wait), each a new
 *  array only if it changed, and the events, oldest first.
 *  `later` runs its argument once, soon (the next frame).
 *  `reread` asks the host for `snapshot`, after a missed message. */
export function createBatch<E>(
  apply: (lists: { seq: number; lists: Lists } | null, events: E[]) => void,
  later: (run: () => void) => void,
  reread: () => void
): Batch<E> {
  // Ours alone: a panel may sort the array it is given, and edits go by position.
  let mine: Record<string, unknown[]> = {};
  let shown: Lists = {};
  let place: Place | null = null;
  let waiting: ListsMsg[] = [];
  let events: E[] = [];
  let asked = false;
  let reading = false;

  const replace = (now: Whole) => {
    place = { epoch: now.epoch, seq: now.seq };
    mine = {};
    shown = {};
    for (const [name, list] of Object.entries(now.lists)) {
      if (!list) continue;
      mine[name] = list;
      shown[name] = [...list];
    }
  };

  /** Applies what waits, up to a message that does not follow. Whether anything changed. */
  const settle = (): boolean => {
    let changed = false;
    const touched = new Set<string>();
    while (waiting.length) {
      const msg = waiting[0];
      if (msg.whole) {
        if (!place || after(msg, place)) {
          replace(msg);
          touched.clear();
          changed = true;
        }
      } else if (!place) {
        break; // The first read is on its way.
      } else if (after(msg, place)) {
        if (msg.epoch !== place.epoch || msg.from > place.seq) {
          if (!reading) {
            reading = true;
            reread();
          }
          break;
        }
        for (const e of msg.edits) {
          const list = (mine[e.list] ??= []);
          if ('gone' in e) {
            const gone = new Set(e.gone);
            mine[e.list] = list.filter((_, i) => !gone.has(i));
          } else list[e.at] = e.item;
          touched.add(e.list);
        }
        place.seq = msg.seq;
        changed = true;
      }
      waiting.shift();
    }
    if (touched.size) {
      shown = { ...shown };
      for (const name of touched) shown[name] = [...mine[name]];
    }
    return changed;
  };

  const flush = () => {
    asked = false;
    const changed = settle();
    const e = events;
    events = [];
    if (changed || e.length) apply(changed && place ? { seq: place.seq, lists: shown } : null, e);
  };
  const ask = () => {
    if (asked) return;
    asked = true;
    later(flush);
  };

  return {
    lists(msg) {
      // Every list anew: what waited is in it.
      if (msg.whole) waiting = [];
      waiting.push(msg);
      ask();
    },
    event(e) {
      events.push(e);
      ask();
    },
    snapshot(now) {
      reading = false;
      if (place && !after(now, place)) return ask();
      replace(now);
      settle();
      apply({ seq: place!.seq, lists: shown }, []);
    },
    unread() {
      reading = false;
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
