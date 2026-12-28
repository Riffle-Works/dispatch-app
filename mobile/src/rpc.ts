import type { CoreEvent, Methods } from './core';

// A JSON-RPC 2.0 client for the Dispatch core, over any transport that
// moves one message at a time. On the phone that is the sealed relay tunnel
// (src/remote.tsx); in tests it is a function. Requests are matched to
// answers by id; `event` notifications from `events.subscribe` go to
// `onEvent` listeners. No React here, so tests drive it directly.

export interface RpcTransport {
  send(text: string): void;
}

/** An error the core answered with, in its own words. */
export class CoreError extends Error {
  readonly code: number;
  /** The core's error kind (`forbidden`, `not_found`…), when it said. */
  readonly kind: string | null;
  readonly hint: string | null;

  constructor(
    message: string,
    code: number,
    kind: string | null,
    hint: string | null
  ) {
    super(hint === null ? message : `${message} ${hint}`);
    this.code = code;
    this.kind = kind;
    this.hint = hint;
  }
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class CoreClient {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly listeners = new Set<(event: CoreEvent) => void>();
  private readonly missedListeners = new Set<() => void>();

  /** How many links to the core have ended: it may be another version after. */
  links = 0;

  constructor(
    private readonly transport: RpcTransport,
    private readonly timeoutMs = 30_000
  ) {}

  /** Calls one of the core's methods and resolves with its result. */
  call<M extends keyof Methods>(
    method: M,
    params: Methods[M]['params']
  ): Promise<Methods[M]['result']> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Your Mac did not answer in time.'));
      }, this.timeoutMs);
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });
      try {
        this.transport.send(
          JSON.stringify({ jsonrpc: '2.0', id, method, params })
        );
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /** Hears every event the core sends after `events.subscribe`. */
  onEvent(listener: (event: CoreEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Hears that the core dropped events this phone was too slow to take. It
   *  sends no more after that until `events.subscribe` is called again. */
  onMissed(listener: () => void): () => void {
    this.missedListeners.add(listener);
    return () => this.missedListeners.delete(listener);
  }

  /** Feeds one message from the core in. Anything unreadable is dropped. */
  receive(text: string): void {
    let message: {
      id?: unknown;
      result?: unknown;
      error?: {
        code?: number;
        message?: string;
        data?: { kind?: string; hint?: string };
      };
      method?: unknown;
      params?: unknown;
    };
    try {
      message = JSON.parse(text) as typeof message;
    } catch {
      return;
    }
    if (typeof message.id === 'number') {
      const pending = this.pending.get(message.id);
      if (pending === undefined) return;
      this.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.error !== undefined) {
        const e = message.error;
        pending.reject(
          new CoreError(
            e.message ?? 'The core refused that.',
            e.code ?? 0,
            e.data?.kind ?? null,
            e.data?.hint ?? null
          )
        );
      } else pending.resolve(message.result);
      return;
    }
    if (message.method === 'event' && typeof message.params === 'object') {
      const event = message.params as CoreEvent;
      for (const listener of this.listeners) listener(event);
    } else if (message.method === 'missed')
      for (const listener of this.missedListeners) listener();
  }

  /** Fails every call still waiting: the session it rode on ended. */
  fail(error: Error): void {
    this.links++;
    for (const [, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }
}
