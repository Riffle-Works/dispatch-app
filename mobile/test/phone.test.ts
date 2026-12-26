import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';

import type { DaemonFrame, PhoneFrame } from '../src/relay/frames';
import { decodeFrame, encodeFrame } from '../src/relay/frames';
import {
  answerHello,
  generateKeyPair,
  parseHello,
  SessionCipher,
} from '../src/relay/handshake';
import { type RelaySocket, RemoteConnection } from '../src/relay/phone';
import {
  CLOSE,
  jsonPayload,
  readPayload,
  sealedPayload,
  TAG,
} from '../src/relay/wire';

// The link's timing, on a fake clock against a core that speaks the sealed
// protocol: when it reconnects, when it calls a quiet link dead, and what it
// must leave alone.

const core = generateKeyPair();

/** How the network and the core behave; tests change it as they go. */
const net = {
  /** Connecting works. Otherwise the phone refuses at once. */
  online: true,
  /** Frames arrive, either way. Otherwise they vanish, with no close. */
  carries: true,
  /** The Mac is on the relay. */
  mac: true,
  heartbeats: true,
  /** One way, ms. */
  delay: 30,
};

let sockets: Socket[] = [];

class Socket implements RelaySocket {
  binaryType = '';
  readyState = 0;
  onopen: RelaySocket['onopen'] = null;
  onmessage: RelaySocket['onmessage'] = null;
  onclose: RelaySocket['onclose'] = null;
  onerror: RelaySocket['onerror'] = null;
  pings = 0;
  private cipher: SessionCipher | null = null;
  private beat: ReturnType<typeof setInterval> | null = null;

  constructor() {
    sockets.push(this);
    if (!net.online) setTimeout(() => this.gone(1006), 5);
    else if (net.carries)
      setTimeout(() => {
        if (this.readyState !== 0) return;
        this.readyState = 1;
        this.onopen?.();
        if (!net.mac) this.gone(CLOSE.daemonOffline);
      }, net.delay * 6);
  }

  get open() {
    return this.readyState < 2;
  }

  gone(code: number) {
    if (!this.open) return;
    this.readyState = 3;
    if (this.beat !== null) clearInterval(this.beat);
    this.onclose?.({ code, reason: '' });
  }

  close() {
    this.gone(1000);
  }

  private down(payload: Uint8Array) {
    setTimeout(() => {
      if (this.open && net.carries) this.onmessage?.({ data: payload });
    }, net.delay);
  }

  frame(header: DaemonFrame, body = '') {
    if (this.cipher === null) throw new Error('no session');
    this.down(
      sealedPayload(
        this.cipher.seal(encodeFrame(header, new TextEncoder().encode(body)))
      )
    );
  }

  send(data: string | ArrayBuffer) {
    const bytes = new Uint8Array(data as ArrayBuffer);
    setTimeout(() => {
      if (!this.open || !net.carries) return;
      const payload = readPayload(bytes);
      if (payload.tag === TAG.hello) {
        const hello = parseHello(payload.json);
        if (hello === null) throw new Error('bad hello');
        const { welcome, keys } = answerHello(core, hello, null);
        this.cipher = new SessionCipher(keys);
        this.down(jsonPayload(TAG.welcome, welcome));
        this.frame({ t: 'ready', name: 'Mac', device: 'd' });
        this.beat = setInterval(() => {
          if (net.heartbeats)
            this.frame({ t: 'rpc' }, '{"jsonrpc":"2.0","method":"heartbeat"}');
        }, 15_000);
        return;
      }
      if (this.cipher === null) throw new Error('sealed before hello');
      const { header } = decodeFrame<PhoneFrame>(
        this.cipher.open(payload.body)
      );
      if (header.t !== 'ping') return;
      this.pings++;
      this.frame({ t: 'pong' });
    }, net.delay);
  }
}

const live = () => sockets.filter((s) => s.open);
const last = () => sockets[sockets.length - 1] as Socket;

/** Advances the clock in small steps, checking one rule at each: never two
 *  sockets at once. */
function run(ms: number) {
  for (let t = 0; t < ms; t += 10) {
    jest.advanceTimersByTime(10);
    expect(live().length).toBeLessThanOrEqual(1);
  }
}

/** How long until the link is ready, in ms, up to `limit`. */
function untilReady(limit = 60_000): number {
  let t = 0;
  while (link.current().kind !== 'ready' && t < limit) {
    run(10);
    t += 10;
  }
  return t;
}

let link: RemoteConnection;

beforeEach(() => {
  jest.useFakeTimers({ now: 1_800_000_000_000 });
  Object.assign(net, {
    online: true,
    carries: true,
    mac: true,
    heartbeats: true,
    delay: 30,
  });
  sockets = [];
  link = new RemoteConnection({
    relay: 'wss://relay.example',
    daemonId: 'a'.repeat(32),
    daemonKey: core.publicKey,
    phone: generateKeyPair(),
    createWebSocket: () => new Socket(),
  });
  link.start();
  run(1000);
  expect(link.current().kind).toBe('ready');
});

afterEach(() => {
  link.stop();
  run(1000);
  expect(live()).toHaveLength(0);
  jest.useRealTimers();
});

describe('after the network returns', () => {
  for (const away of [3, 16, 32, 62, 120, 600])
    test(`reconnects within 2.5 s of ${away} s away`, () => {
      net.online = false;
      last().gone(1006);
      run(away * 1000);
      net.online = true;
      expect(untilReady()).toBeLessThanOrEqual(2500);
    });

  test('tries no more than every 2 s while there is no network', () => {
    net.online = false;
    last().gone(1006);
    sockets = [];
    run(60_000);
    expect(sockets.length).toBeLessThanOrEqual(31);
  });

  test('a Mac that is offline is still asked on the slower backoff', () => {
    net.mac = false;
    last().gone(CLOSE.daemonOffline);
    sockets = [];
    run(300_000);
    expect(link.current().kind).toBe('offline');
    expect(sockets.length).toBeLessThanOrEqual(15);
  });
});

describe('a link that goes silent', () => {
  test('is noticed and replaced within about 35 s', () => {
    net.carries = false;
    run(36_000);
    expect(sockets).toHaveLength(2);
    expect(link.current().kind).toBe('connecting');
    net.carries = true;
    expect(untilReady()).toBeLessThanOrEqual(21_000);
  });

  test('gives up on a connect that hangs', () => {
    net.carries = false;
    last().gone(1006);
    run(5000);
    expect(link.current().kind).toBe('connecting');
    net.carries = true;
    expect(untilReady()).toBeLessThanOrEqual(21_000);
  });

  test('a quiet link with heartbeats is left alone, with no pings', () => {
    run(600_000);
    expect(sockets).toHaveLength(1);
    expect(last().pings).toBe(0);
  });

  test('a core that sends no heartbeat is asked, not cut off', () => {
    net.heartbeats = false;
    run(600_000);
    expect(sockets).toHaveLength(1);
    expect(link.current().kind).toBe('ready');
    expect(last().pings).toBeGreaterThan(20);
    expect(last().pings).toBeLessThanOrEqual(30);
  });

  test('allows more time after each cut, so one slow answer gets through', () => {
    // Each link connects, then nothing arrives.
    const cuts: number[] = [];
    for (let i = 0; i < 4; i++) {
      net.carries = false;
      const n = sockets.length;
      let t = 0;
      while (sockets.length === n && t < 200_000) {
        run(100);
        t += 100;
      }
      cuts.push(Math.round(t / 1000));
      net.carries = true;
      untilReady();
    }
    expect(cuts[0]).toBeLessThanOrEqual(35);
    expect(cuts[1]).toBeGreaterThanOrEqual(75);
    expect(cuts[2]).toBeGreaterThanOrEqual(135);
    expect(cuts[3]).toBeLessThanOrEqual(141);
    // A link that then lasts is trusted afresh.
    run(400_000);
    net.carries = false;
    const n = sockets.length;
    run(36_000);
    expect(sockets.length).toBe(n + 1);
  });
});

describe('coming to the front', () => {
  test('reconnects at once when the link was lost', () => {
    net.online = false;
    last().gone(1006);
    run(5000);
    link.setActive(false);
    run(100_000);
    net.online = true;
    link.setActive(true);
    expect(untilReady()).toBeLessThanOrEqual(1000);
  });

  test('replaces a link that has surely died, at once', () => {
    link.setActive(false);
    net.carries = false;
    run(130_000);
    net.carries = true;
    link.setActive(true);
    expect(sockets).toHaveLength(2);
    expect(untilReady()).toBeLessThanOrEqual(1000);
  });

  test('checks a link that may have died, and replaces it within 3 s', () => {
    link.setActive(false);
    net.carries = false;
    run(60_000);
    link.setActive(true);
    net.carries = true;
    last().onmessage = null;
    run(2100);
    expect(sockets).toHaveLength(2);
    expect(untilReady()).toBeLessThanOrEqual(900);
  });

  test('keeps a link that still answers, and its calls', () => {
    net.heartbeats = false;
    link.setActive(false);
    run(60_000);
    link.setActive(true);
    run(10_000);
    expect(sockets).toHaveLength(1);
    expect(last().pings).toBe(1);
  });

  test('leaves a busy link alone when the app was only covered', () => {
    // A slow answer is arriving; Control Centre opens and closes.
    net.carries = false;
    run(18_000);
    link.setActive(true);
    run(5000);
    link.setActive(true);
    run(5000);
    expect(sockets).toHaveLength(1);
  });

  test('does not restart a connect that just began', () => {
    net.delay = 400;
    last().gone(1006);
    run(1100);
    const n = sockets.length;
    for (let i = 0; i < 10; i++) {
      link.setActive(false);
      link.setActive(true);
      run(100);
    }
    expect(sockets).toHaveLength(n);
    expect(untilReady()).toBeLessThanOrEqual(4000);
  });

  test('does not ask again after the Mac refused this phone', () => {
    last().gone(1006);
    run(1000);
    last().onmessage?.({
      data: jsonPayload(TAG.reject, { reason: 'unknown-device' }),
    });
    expect(link.current().kind).toBe('refused');
    const n = sockets.length;
    link.setActive(false);
    link.setActive(true);
    run(60_000);
    expect(sockets).toHaveLength(n);
  });
});

describe('in the background', () => {
  test('opens nothing and sends nothing', () => {
    link.setActive(false);
    net.heartbeats = false;
    run(60_000);
    expect(last().pings).toBe(0);
    last().gone(1006);
    run(600_000);
    expect(sockets).toHaveLength(1);
  });

  test('a stopped link stays stopped when the app returns', () => {
    link.setActive(false);
    link.stop();
    link.setActive(true);
    run(5000);
    expect(sockets).toHaveLength(1);
  });
});

describe('asking by hand', () => {
  test('keeps a working link', () => {
    link.retryNow();
    run(10_000);
    expect(sockets).toHaveLength(1);
  });

  test('replaces a silent one within 3 s', () => {
    net.carries = false;
    link.retryNow();
    run(2100);
    expect(sockets).toHaveLength(2);
  });

  test('connects at once while waiting to retry', () => {
    net.mac = false;
    last().gone(CLOSE.daemonOffline);
    run(20_000);
    net.mac = true;
    link.retryNow();
    expect(untilReady()).toBeLessThanOrEqual(1000);
  });
});
