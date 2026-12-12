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
  /** Bumped by each write, so a load that started earlier cannot undo it. */
  version: number;
  listeners: Set<() => void>;
}

/** How long writes to disk wait, so a burst of updates is one write. */
const WRITE_DELAY_MS = 1000;

export class Store {
  private readonly entries = new Map<string, Entry>();
  private readonly dirty = new Set<string>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly disk: Disk | null = null) {}

  private entry(key: string): Entry {
    let entry = this.entries.get(key);
    if (entry === undefined) {
      entry = {
        data: readDisk(this.disk, key),
        loading: null,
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
    entry.data = data;
    entry.version++;
    for (const listener of entry.listeners) listener();
    this.save(key);
  }

  /** Changes `key`'s data in place of a reload; `change` returns the same
   *  data to leave it, or undefined when it cannot tell. */
  update<T>(key: string, change: (data: T) => T | undefined): boolean {
    const entry = this.entry(key);
    if (entry.data === undefined) return false;
    const next = change(entry.data as T);
    if (next === undefined) return false;
    this.set(key, next);
    return true;
  }

  /** Loads `key`, joining a load already in flight. */
  load<T>(key: string, load: () => Promise<T>): Promise<T> {
    const entry = this.entry(key);
    if (entry.loading !== null) return entry.loading as Promise<T>;
    const started = entry.version;
    const loading = load().then(
      (data) => {
        entry.loading = null;
        // A change applied meanwhile is newer than what this read saw.
        if (entry.version === started) this.set(key, data);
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
    if (disk === null) return;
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
    if (this.timer === null)
      this.timer = setTimeout(() => this.flush(), WRITE_DELAY_MS);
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
