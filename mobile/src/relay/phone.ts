import { utf8Decode, utf8Encode } from './bytes';
import type { DaemonFrame, PhoneFrame } from './frames';
import { decodeFrame, encodeFrame } from './frames';
import type { KeyPair, RandomBytes, Welcome } from './handshake';
import { defaultRandom, PhoneHandshake, SessionCipher } from './handshake';
import {
  binaryOf,
  CLOSE,
  jsonPayload,
  readPayload,
  sealedPayload,
  TAG,
} from './wire';

// The phone's end of a relayed session with a Dispatch core: one JSON-RPC
// message per sealed `rpc` frame, carried through the relay, which sees only
// ciphertext. One RemoteConnection is one paired core. It keeps itself
// connected with a capped backoff while started, and says where it stands
// through `onStatus`.
//
// A link can die without a close: a lost signal, a Mac gone to sleep. The
// core says something at least every 15 s (its heartbeat), so a link quiet
// for longer is asked with a ping, which every core answers, and replaced
// when that goes unanswered too. Quiet alone is never enough: an older core
// sends no heartbeat, and a busy one may hold only news a phone does not hear.

/** Quiet for this long: ask a ready link, give up on one still connecting. */
const QUIET_MS = 20_000;
/** How long a ping may go unanswered. One large answer on a slow network
 *  holds up everything behind it and looks the same as a dead link, and
 *  starting over asks for it again, so each cut allows the next link more. */
const ANSWER_MS = [15_000, 60_000, 120_000] as const;
/** The same, when the person is waiting: back from the background, Retry. */
const ANSWER_SOON_MS = 2_000;
/** A link that lasts this long is trusted afresh. */
const LASTED_MS = 5 * 60_000;
/** The relay drops a phone it has not heard from for this long. */
const SURELY_DEAD_MS = 120_000;
/** A connect left this long in the background has likely died with it. */
const CONNECT_STALE_MS = 5_000;
/** Between tries that never reached the relay. Nothing tells the app that
 *  the network is back, so this is how long that can go unnoticed. */
const UNREACHED_MS = 2_000;

/** The parts of a WebSocket this needs; React Native's and Bun's both fit. */
export interface RelaySocket {
  binaryType: string;
  readonly readyState: number;
  send(data: string | ArrayBuffer): void;
  close(code?: number, reason?: string): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number; reason: string }) => void) | null;
  onerror: (() => void) | null;
}

export type RemoteStatus =
  | { kind: 'connecting' }
  | { kind: 'ready'; name: string; device: string }
  /** The relay is reachable but the daemon is not on it: the Mac is asleep,
   *  offline, or Dispatch is not running. */
  | { kind: 'offline' }
  /** The daemon refused this phone. Retrying will not help. */
  | { kind: 'refused'; reason: string }
  | { kind: 'error'; message: string }
  | { kind: 'stopped' };

interface RemoteConnectionOptions {
  relay: string;
  daemonId: string;
  daemonKey: Uint8Array;
  phone: KeyPair;
  /** Present for the first connection after scanning a code. */
  pairing?: { offerId: string; code: Uint8Array; name: string };
  createWebSocket: (url: string) => RelaySocket;
  random?: RandomBytes;
  /** Upper bound on the reconnect backoff. */
  maxBackoffMs?: number;
}

interface Session {
  socket: RelaySocket;
  cipher: SessionCipher | null;
  handshake: PhoneHandshake;
  /** The relay answered; a socket that never opens did not reach it. */
  opened: boolean;
}

export class RemoteConnection {
  private status: RemoteStatus = { kind: 'stopped' };
  private readonly listeners = new Set<(status: RemoteStatus) => void>();
  private readonly rpcListeners = new Set<(text: string) => void>();
  private session: Session | null = null;
  private pairing: RemoteConnectionOptions['pairing'];
  /** The daemon's ready, held until it answers our first frame (pairing). */
  private awaitingPairing: { name: string; device: string } | null = null;
  private started = false;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** False in the background, where nothing is retried or checked. */
  private active = true;
  /** Fires when the link has been quiet too long. */
  private quietTimer: ReturnType<typeof setTimeout> | null = null;
  private heardAt = 0;
  private readyAt = 0;
  /** Links given up as silent since one last lasted. */
  private cuts = 0;

  constructor(private readonly options: RemoteConnectionOptions) {
    this.pairing = options.pairing;
  }

  /** Where the session stands now. */
  current(): RemoteStatus {
    return this.status;
  }

  /** Hears every status change; returns the unsubscribe. */
  onStatus(listener: (status: RemoteStatus) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Hears every JSON-RPC message the core sends : answers,
   *  events and streams, as text. Returns the unsubscribe. */
  onRpc(listener: (text: string) => void): () => void {
    this.rpcListeners.add(listener);
    return () => this.rpcListeners.delete(listener);
  }

  /** Sends one JSON-RPC message to the core . Throws when the
   *  session is not ready; callers wait for `ready` first. */
  sendRpc(text: string): void {
    if (this.status.kind !== 'ready') throw new Error('not connected');
    this.sendFrame({ t: 'rpc' }, utf8Encode(text));
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.attempt = 0;
    this.open();
  }

  stop(): void {
    this.started = false;
    this.drop('stopped');
    this.setStatus({ kind: 'stopped' });
  }

  /** The person asked: reconnects now rather than after the backoff. A link
   *  that is ready is asked first and kept if it answers. */
  retryNow(): void {
    if (!this.started) return;
    if (this.status.kind === 'ready') this.ask(ANSWER_SOON_MS);
    else this.reconnect();
  }

  /** Whether the app is in front. In the background nothing is retried or
   *  checked; coming back makes up for it at once. Saying `true` again (iOS
   *  does after covering the app for a moment) only cuts a retry's wait. */
  setActive(active: boolean): void {
    const wasActive = this.active;
    this.active = active;
    if (!active) {
      this.clearTimers();
      return;
    }
    if (!this.started || this.status.kind === 'refused') return;
    const quiet = Date.now() - this.heardAt;
    if (this.session === null || quiet >= SURELY_DEAD_MS) this.reconnect();
    else if (wasActive) return;
    else if (this.status.kind !== 'ready' && quiet >= CONNECT_STALE_MS)
      this.reconnect();
    else if (this.status.kind === 'ready' && quiet >= QUIET_MS)
      this.ask(ANSWER_SOON_MS);
    else this.watch();
  }

  /** A new link in place of whatever there is, with a fresh backoff. */
  private reconnect(): void {
    this.attempt = 0;
    this.drop('retry');
    this.open();
  }

  /** Lets go of the session, its timers and its socket. The session goes
   *  first, so nothing the old socket still says is heard. */
  private drop(reason: string): void {
    this.clearTimers();
    const socket = this.session?.socket;
    this.session = null;
    this.teardown();
    socket?.close(1000, reason);
  }

  private clearTimers(): void {
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    if (this.quietTimer !== null) clearTimeout(this.quietTimer);
    this.retryTimer = null;
    this.quietTimer = null;
  }

  /** Starts the quiet period over: something was just heard, or begun. */
  private watch(): void {
    this.whenQuiet(QUIET_MS, () => {
      if (this.status.kind === 'ready')
        this.ask(ANSWER_MS[Math.min(this.cuts, 2)] ?? 120_000);
      else this.reconnect();
    });
  }

  /** Pings the core, and replaces the link unless it says anything within
   *  `ms`. */
  private ask(ms: number): void {
    this.sendFrame({ t: 'ping' });
    this.whenQuiet(ms, () => {
      this.cuts++;
      this.reconnect();
    });
  }

  private whenQuiet(ms: number, then: () => void): void {
    if (this.quietTimer !== null) clearTimeout(this.quietTimer);
    this.quietTimer = null;
    if (!this.active) return;
    this.quietTimer = setTimeout(() => {
      this.quietTimer = null;
      if (this.started && this.status.kind !== 'refused') then();
    }, ms);
  }

  private setStatus(status: RemoteStatus): void {
    this.status = status;
    for (const listener of this.listeners) listener(status);
  }

  private open(): void {
    const handshake = new PhoneHandshake(
      this.options.phone,
      this.options.daemonKey,
      this.pairing ?? null,
      this.options.random ?? defaultRandom
    );
    const url = `${this.options.relay.replace(/\/+$/, '')}/v1/phone/${this.options.daemonId}`;
    const socket = this.options.createWebSocket(url);
    socket.binaryType = 'arraybuffer';
    const session: Session = {
      socket,
      cipher: null,
      handshake,
      opened: false,
    };
    this.session = session;
    this.heardAt = Date.now();
    this.setStatus({ kind: 'connecting' });
    this.watch();

    socket.onopen = () => {
      if (this.session !== session) return;
      session.opened = true;
      send(socket, jsonPayload(TAG.hello, handshake.hello));
    };
    socket.onmessage = (event) => {
      if (this.session !== session) return;
      const bytes = binaryOf(event.data);
      if (bytes === null) return;
      this.heardAt = Date.now();
      if (this.heardAt - this.readyAt >= LASTED_MS) this.cuts = 0;
      this.watch();
      try {
        this.receive(session, bytes);
      } catch (error) {
        // A frame that fails to open means tampering or a lost frame: the
        // only safe move is a new session.
        this.setStatus({
          kind: 'error',
          message: error instanceof Error ? error.message : String(error),
        });
        socket.close(1000, 'bad frame');
      }
    };
    socket.onclose = (event) => {
      if (this.session !== session) return;
      this.session = null;
      this.clearTimers();
      this.teardown();
      if (this.status.kind === 'refused' || !this.started) return;
      if (event.code === CLOSE.daemonOffline)
        this.setStatus({ kind: 'offline' });
      else if (this.status.kind !== 'error')
        this.setStatus({ kind: 'error', message: 'disconnected' });
      this.scheduleRetry(session.opened);
    };
    socket.onerror = () => {
      // onclose follows and decides what happens next.
    };
  }

  private scheduleRetry(reached: boolean): void {
    if (!this.started || !this.active) return;
    const cap = this.options.maxBackoffMs ?? 30_000;
    const backoff = 1000 * 2 ** Math.min(this.attempt, 5);
    const delay = Math.min(cap, backoff, reached ? cap : UNREACHED_MS);
    // Tries that never left the phone say nothing about the Mac or the relay.
    this.attempt = reached ? this.attempt + 1 : Math.max(this.attempt, 1);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.started) this.open();
    }, delay);
  }

  private receive(session: Session, bytes: Uint8Array): void {
    const payload = readPayload(bytes);
    if (session.cipher === null) {
      if (payload.tag === TAG.welcome) {
        session.cipher = new SessionCipher(
          session.handshake.finish(payload.json as Welcome)
        );
        return;
      }
      if (payload.tag === TAG.reject) {
        const reason =
          (payload.json as { reason?: string } | null)?.reason ?? 'refused';
        this.setStatus({ kind: 'refused', reason });
        session.socket.close(1000, 'refused');
        return;
      }
      throw new Error('unexpected frame before the handshake finished');
    }
    if (payload.tag !== TAG.sealed) throw new Error('unexpected clear frame');
    const { header, body } = decodeFrame<DaemonFrame>(
      session.cipher.open(payload.body)
    );
    this.handle(header, body);
  }

  private handle(frame: DaemonFrame, body: Uint8Array): void {
    switch (frame.t) {
      case 'ready':
        // The first sealed frame proves the daemon. While pairing, the daemon
        // records this phone only once a sealed frame of ours proves we hold
        // the code, so send one and wait for its answer before calling the
        // phone paired; dropping the code any sooner could strand it.
        if (this.pairing !== undefined) {
          this.awaitingPairing = { name: frame.name, device: frame.device };
          this.sendFrame({ t: 'ping' });
          return;
        }
        this.becomeReady(frame.name, frame.device);
        return;
      case 'rpc': {
        const text = utf8Decode(body);
        for (const listener of this.rpcListeners) listener(text);
        return;
      }
      case 'error':
        // The core answers errors as JSON-RPC; this is the tunnel's own.
        return;
      case 'pong': {
        const waiting = this.awaitingPairing;
        if (waiting === null) return;
        this.awaitingPairing = null;
        this.pairing = undefined;
        this.becomeReady(waiting.name, waiting.device);
        return;
      }
    }
  }

  private becomeReady(name: string, device: string): void {
    this.attempt = 0;
    this.readyAt = Date.now();
    // Sockets opened while connecting were waiting on ready.
    this.setStatus({ kind: 'ready', name, device });
  }

  private sendFrame(frame: PhoneFrame, body?: Uint8Array): void {
    const session = this.session;
    if (session?.cipher === null || session === null) {
      throw new Error('not connected');
    }
    send(
      session.socket,
      sealedPayload(session.cipher.seal(encodeFrame(frame, body)))
    );
  }

  /** Forgets a pairing half done on the session that ended. */
  private teardown(): void {
    this.awaitingPairing = null;
  }
}

function send(socket: RelaySocket, payload: Uint8Array): void {
  socket.send(copy(payload).buffer as ArrayBuffer);
}

// An exact-length copy: a subarray's .buffer is the whole parent buffer.
function copy(bytes: Uint8Array): Uint8Array {
  return Uint8Array.from(bytes);
}
