import type { RemoteStatus } from './relay/phone';
import type { Tone } from './theme';

// How the app describes its link to the Mac, as a person reads it. Pure, so
// the wording and the no-flicker rule are tested without a socket.
//
// The connection retries on a backoff, and each retry passes through
// `connecting` for a moment. Shown as is, a Mac that is simply off makes the
// notice flip between a spinner and "offline" every few seconds, so while a
// retry is in flight the last settled state stays, with a spinner.

/** A status the connection rested in: anything but `connecting`. */
export type SettledStatus = Exclude<RemoteStatus, { kind: 'connecting' }>;

export interface ConnectionView {
  kind: 'connecting' | 'offline' | 'unreachable' | 'refused' | 'stopped';
  tone: Tone;
  title: string;
  /** What to do about it; empty when there is nothing to do. */
  detail: string;
  /** A try is in flight: show a spinner. */
  busy: boolean;
  /** Whether Retry can help. A refusal needs a new pairing instead. */
  canRetry: boolean;
}

/** What to show for the link, or null once it is ready. `settled` is the
 *  last status that was not `connecting`. */
export function connectionView(
  status: RemoteStatus,
  settled: SettledStatus | null,
  macName: string
): ConnectionView | null {
  if (status.kind === 'ready') return null;
  if (status.kind !== 'connecting') return settledView(status, macName);
  if (
    settled === null ||
    settled.kind === 'ready' ||
    settled.kind === 'stopped'
  )
    return {
      kind: 'connecting',
      tone: 'blue',
      title: `Connecting to ${macName}…`,
      detail: '',
      busy: true,
      canRetry: false,
    };
  const view = settledView(settled, macName);
  return view === null ? null : { ...view, busy: true };
}

/** The status to remember as settled after `status`: unchanged while
 *  connecting. */
export function nextSettled(
  settled: SettledStatus | null,
  status: RemoteStatus
): SettledStatus | null {
  return status.kind === 'connecting' ? settled : status;
}

function settledView(
  status: SettledStatus,
  macName: string
): ConnectionView | null {
  switch (status.kind) {
    case 'ready':
      return null;
    case 'offline':
      return {
        kind: 'offline',
        tone: 'amber',
        title: `${macName} is offline`,
        detail: 'Open Dispatch on your Mac or wake it. Reconnects on its own.',
        busy: false,
        canRetry: true,
      };
    case 'error':
      return {
        kind: 'unreachable',
        tone: 'amber',
        title: `Can’t reach ${macName}`,
        detail: 'Check this phone is online. Still trying.',
        busy: false,
        canRetry: true,
      };
    case 'refused':
      return {
        kind: 'refused',
        tone: 'red',
        title: `${macName} refused this phone`,
        detail: refusalText(status.reason),
        busy: false,
        canRetry: false,
      };
    case 'stopped':
      return {
        kind: 'stopped',
        tone: 'gray',
        title: 'Not connected',
        detail: '',
        busy: false,
        canRetry: false,
      };
  }
}

/** Why the core refused this phone, and what to do about it. */
export function refusalText(reason: string): string {
  switch (reason) {
    case 'pairing-expired':
      return 'That code has expired or was already used. Show a new one on your Mac in Dispatch › Settings › iPhone.';
    case 'unknown-device':
      return 'Your Mac no longer knows this phone. Pair it again.';
    case 'wrong-daemon':
      return 'That code is for a different Mac.';
    default:
      return 'Your Mac refused the connection.';
  }
}

/** The parts of a RemoteConnection that waiting for it needs. */
export interface Connectable {
  current(): RemoteStatus;
  onStatus(listener: (status: RemoteStatus) => void): () => void;
}

/**
 * Resolves once `connection` is ready; rejects when the Mac is offline,
 * refuses this phone, or `timeoutMs` passes. For one-shot work (the
 * background check), where waiting out the reconnect backoff is pointless.
 */
export function waitForReady(
  connection: Connectable,
  timeoutMs: number
): Promise<void> {
  return new Promise((resolve, reject) => {
    let off = () => {};
    const timer = setTimeout(() => {
      off();
      reject(new Error('timed out'));
    }, timeoutMs);
    const settle = (status: RemoteStatus): boolean => {
      if (status.kind === 'ready') {
        clearTimeout(timer);
        off();
        resolve();
        return true;
      }
      if (status.kind === 'offline' || status.kind === 'refused') {
        clearTimeout(timer);
        off();
        reject(new Error(status.kind));
        return true;
      }
      return false;
    };
    off = connection.onStatus((s) => {
      settle(s);
    });
    settle(connection.current());
  });
}
