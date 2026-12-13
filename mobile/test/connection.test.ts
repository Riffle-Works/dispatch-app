import { describe, expect, test } from 'bun:test';

import {
  type Connectable,
  connectionView,
  nextSettled,
  waitForReady,
} from '../src/connection';
import type { RemoteStatus } from '../src/relay';

const MAC = "Ada's Mac";
const READY = { kind: 'ready', name: MAC, device: 'd' } as const;

describe('the connection notice', () => {
  test('is hidden while the link is ready', () => {
    expect(connectionView(READY, READY, MAC)).toBeNull();
  });

  test('says Connecting on the first try', () => {
    const view = connectionView({ kind: 'connecting' }, null, MAC);
    expect(view?.kind).toBe('connecting');
    expect(view?.title).toBe(`Connecting to ${MAC}…`);
    expect(view?.busy).toBe(true);
    expect(view?.canRetry).toBe(false);
  });

  test('says Connecting when a working link drops and retries', () => {
    expect(connectionView({ kind: 'connecting' }, READY, MAC)?.kind).toBe(
      'connecting'
    );
  });

  test('names the Mac and what to do when it is offline', () => {
    const view = connectionView({ kind: 'offline' }, { kind: 'offline' }, MAC);
    expect(view?.kind).toBe('offline');
    expect(view?.title).toBe(`${MAC} is offline`);
    expect(view?.detail).toContain('Open Dispatch on your Mac');
    expect(view?.canRetry).toBe(true);
  });

  test('keeps the offline wording through a retry, with a spinner', () => {
    const view = connectionView(
      { kind: 'connecting' },
      { kind: 'offline' },
      MAC
    );
    expect(view?.kind).toBe('offline');
    expect(view?.busy).toBe(true);
  });

  test('never shows the socket’s error text', () => {
    const error = { kind: 'error', message: 'disconnected' } as const;
    const view = connectionView(error, error, MAC);
    expect(view?.kind).toBe('unreachable');
    expect(JSON.stringify(view)).not.toContain('disconnected');
  });

  test('a refusal offers no retry and says why', () => {
    const refused = { kind: 'refused', reason: 'unknown-device' } as const;
    const view = connectionView(refused, refused, MAC);
    expect(view?.kind).toBe('refused');
    expect(view?.canRetry).toBe(false);
    expect(view?.detail).toContain('Pair it again');
  });

  test('remembers the last settled status through connecting', () => {
    const offline = { kind: 'offline' } as const;
    expect(nextSettled(null, offline)).toEqual(offline);
    expect(nextSettled(offline, { kind: 'connecting' })).toEqual(offline);
    expect(nextSettled(offline, READY)).toEqual(READY);
  });
});

/** A connection whose status the test moves by hand. */
function fake(start: RemoteStatus) {
  let status = start;
  const listeners = new Set<(s: RemoteStatus) => void>();
  const connection: Connectable = {
    current: () => status,
    onStatus(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const move = (next: RemoteStatus) => {
    status = next;
    for (const l of listeners) l(next);
  };
  return { connection, move, listeners };
}

describe('waiting for the link', () => {
  test('resolves once ready, and stops listening', async () => {
    const f = fake({ kind: 'connecting' });
    const done = waitForReady(f.connection, 1000);
    f.move(READY);
    await done;
    expect(f.listeners.size).toBe(0);
  });

  test('resolves at once when already ready', async () => {
    await waitForReady(fake(READY).connection, 1000);
  });

  test('gives up when the Mac is offline rather than waiting out retries', () => {
    const f = fake({ kind: 'connecting' });
    const done = waitForReady(f.connection, 1000);
    f.move({ kind: 'offline' });
    return expect(done).rejects.toThrow('offline');
  });

  test('gives up after the timeout', () => {
    const f = fake({ kind: 'connecting' });
    return expect(waitForReady(f.connection, 10)).rejects.toThrow('timed out');
  });
});
