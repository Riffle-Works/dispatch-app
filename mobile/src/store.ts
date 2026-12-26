// What the screens read from the core, kept between screens and launches.
// Each query is one entry by key: every screen showing it shares the data
// and the request in flight, and the last answer is written to disk so the
// next launch draws it at once, before the relay has even connected. No
// React here, so tests drive it directly.

/** Where entries are kept between launches. */
export interface Disk {
  read(key: string): string | null;
  write(key: string, text: string): void;
}

interface Entry {
  data: unknown;
  /** The request in flight, so a second reader joins it. */
  loading: Promise<unknown> | null;
  /** What that request must see at least; see `load`. */
  since: number;
  /** How many requests were ever started. */
  loads: number;
  /** Updates made while it is in flight, made again on its answer. */
  during: ((data: unknown) => unknown)[];
  /** Bumped by each `set`, so a load that started earlier cannot undo it. */
  version: number;
  listeners: Set<() => void>;
}

/** How long writes to disk wait, so a burst of updates is one write. */
const WRITE_DELAY_MS = 1000;

/** The least time between writes: while agents work, the runs change every
 *  second, and each write is the whole list. Leaving the app writes at once
 *  (src/cache.ts), so only a crash loses this much. */
const WRITE_EVERY_MS = 30_000;

export class Store {
  private readonly entries = new Map<string, Entry>();
  private readonly dirty = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private wroteAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly disk: Disk | null = null) {}

  private entry(key: string): Entry {
    let entry = this.entries.get(key);
    if (entry === undefined) {
      entry = {
        data: readDisk(this.disk, key),
        loading: null,
        since: 0,
        loads: 0,
        during: [],
        version: 0,
        listeners: new Set(),
      };
      this.entries.set(key, entry);
    }
    return entry;
  }

  /** The data kept for `key`: this session's, else the last launch's. */
  get<T>(key: string): T | undefined {
    return this.entry(key).data as T | undefined;
  }

  /** Replaces `key`'s data and tells its readers. */
  set<T>(key: string, data: T): void {
    const entry = this.entry(key);
    if (entry.data === data) return;
    entry.version++;
    this.put(key, entry, data);
  }

  private put(key: string, entry: Entry, data: unknown): void {
    if (entry.data === data) return;
    entry.data = data;
    for (const listener of entry.listeners) listener();
    this.save(key);
  }

  /** Changes `key`'s data in place of a reload; `change` returns the same
   *  data to leave it, or undefined when it cannot tell. While a load is in
   *  flight the change is made again on its answer, which may be older or
   *  newer than it: `change` must come to the same either way. */
  update<T>(key: string, change: (data: T) => T | undefined): boolean {
    const entry = this.entry(key);
    if (entry.loading !== null)
      entry.during.push(change as (data: unknown) => unknown);
    if (entry.data === undefined) return entry.loading !== null;
    const next = change(entry.data as T);
    if (next === undefined) return false;
    this.put(key, entry, next);
    return true;
  }

  /** How many loads of `key` were ever started. */
  loads(key: string): number {
    return this.entry(key).loads;
  }

  /** The load of `key` in flight, if any. */
  loading(key: string): Promise<unknown> | null {
    return this.entry(key).loading;
  }

  /** Loads `key`, joining a load already in flight, unless that one started
   *  before `since` (a count that only grows): its answer may be older than
   *  what the caller must see, so another load follows it. */
  load<T>(key: string, load: () => Promise<T>, since = 0): Promise<T> {
    const entry = this.entry(key);
    if (entry.loading !== null) {
      if (entry.since >= since) return entry.loading as Promise<T>;
      const again = () => this.load(key, load, since);
      return entry.loading.then(again, again);
    }
    entry.since = since;
    entry.loads++;
    entry.during = [];
    const started = entry.version;
    const loading = load().then(
      (data) => {
        entry.loading = null;
        // Data set meanwhile is newer than what this read saw.
        if (entry.version === started)
          this.put(
            key,
            entry,
            entry.during.reduce<unknown>((d, change) => change(d) ?? d, data)
          );
        return data;
      },
      (error: unknown) => {
        entry.loading = null;
        throw error;
      }
    );
    entry.loading = loading;
    return loading;
  }

  /** Hears every change to `key`; returns the unsubscribe. */
  subscribe(key: string, listener: () => void): () => void {
    const entry = this.entry(key);
    entry.listeners.add(listener);
    return () => {
      entry.listeners.delete(listener);
    };
  }

  /** Writes what changed to disk now. */
  flush(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const disk = this.disk;
    if (disk === null || this.dirty.size === 0) return;
    this.wroteAt = Date.now();
    for (const key of this.dirty) {
      try {
        disk.write(key, JSON.stringify(this.entries.get(key)?.data ?? null));
      } catch {
        // A cache that cannot be written only costs the next cold start.
      }
    }
    this.dirty.clear();
  }

  private save(key: string): void {
    if (this.disk === null) return;
    this.dirty.add(key);
    if (this.timer !== null) return;
    const wait = this.wroteAt + WRITE_EVERY_MS - Date.now();
    // A clock set back must not put the next write off for longer.
    this.timer = setTimeout(
      () => this.flush(),
      Math.min(Math.max(wait, WRITE_DELAY_MS), WRITE_EVERY_MS)
    );
  }
}

function readDisk(disk: Disk | null, key: string): unknown {
  if (disk === null) return undefined;
  try {
    const text = disk.read(key);
    if (text === null) return undefined;
    const data: unknown = JSON.parse(text);
    return data === null ? undefined : data;
  } catch {
    return undefined;
  }
}
