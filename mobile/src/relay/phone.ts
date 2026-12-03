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
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.session?.socket.close(1000, 'stopped');
    this.teardown();
    this.setStatus({ kind: 'stopped' });
  }

  /** Reconnects now rather than after the backoff, e.g. on app foreground. */
  retryNow(): void {
    if (!this.started || this.status.kind === 'ready') return;
    if (this.retryTimer !== null) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.attempt = 0;
    this.session?.socket.close(1000, 'retry');
    this.session = null;
    this.teardown();
    this.open();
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
    const session: Session = { socket, cipher: null, handshake };
    this.session = session;
    this.setStatus({ kind: 'connecting' });

    socket.onopen = () => {
      send(socket, jsonPayload(TAG.hello, handshake.hello));
    };
    socket.onmessage = (event) => {
      if (this.session !== session) return;
      const bytes = binaryOf(event.data);
      if (bytes === null) return;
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
      this.teardown();
      if (this.status.kind === 'refused' || !this.started) return;
      if (event.code === CLOSE.daemonOffline)
        this.setStatus({ kind: 'offline' });
      else if (this.status.kind !== 'error')
        this.setStatus({ kind: 'error', message: 'disconnected' });
      this.scheduleRetry();
    };
    socket.onerror = () => {
      // onclose follows and decides what happens next.
    };
  }

  private scheduleRetry(): void {
    if (!this.started) return;
    const cap = this.options.maxBackoffMs ?? 30_000;
    const delay = Math.min(cap, 1000 * 2 ** Math.min(this.attempt, 5));
    this.attempt++;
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
