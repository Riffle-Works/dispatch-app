import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState } from 'react-native';

import { nextSettled, refusalText, type SettledStatus } from './connection';
import type { CoreEvent } from './core';
import {
  activeMac,
  addMac,
  EMPTY,
  type MacList,
  type Paired,
  parseMacList,
  removeMac,
  selectMac,
} from './macs';
import {
  fromBase64Url,
  type PairingOffer,
  publicKeyOf,
  type RelaySocket,
  RemoteConnection,
  type RemoteStatus,
  toBase64Url,
} from './relay';
import { mark } from './perf';
import { CoreClient } from './rpc';

// The one link to the paired Mac. Every call to the Dispatch core and the
// events it sends go through a RemoteConnection as JSON-RPC: end-to-end
// encrypted, through the relay, with no token on the phone. What is kept is
// this phone's X25519 key and the core's, in the keychain, readable only on
// this device while unlocked.

// Every paired Mac's keys and which one is in use (src/macs.ts). Builds
// that knew one Mac wrote it under v1; parseMacList still reads that.
const STORE_KEY = 'dispatch.pairing.v1';

interface RemoteValue {
  /** False until the keychain has been read. */
  loaded: boolean;
  /** The Mac in use, or null before the first pairing. */
  paired: Paired | null;
  /** Every Mac this phone is paired with, the one in use among them. */
  macs: Paired[];
  status: RemoteStatus;
  /** The last status that was not `connecting`, for this connection. */
  settled: SettledStatus | null;
  client: CoreClient | null;
  /** Grows each time the core dropped events: what events keep current must
   *  be read again. */
  missed: number;
  /** Every event the core sends while connected. */
  subscribe(listener: (event: CoreEvent) => void): () => void;
  /** Pairs with the offer a QR code carried; resolves once the Mac accepted. */
  pair(offer: PairingOffer, deviceName: string): Promise<void>;
  /** Talks to another paired Mac from now on. */
  switchTo(daemonId: string): Promise<void>;
  /** Forgets a Mac on this phone (the one in use by default). Unpair it on
   *  the Mac too. */
  forget(daemonId?: string): Promise<void>;
  retry(): void;
}

const RemoteContext = createContext<RemoteValue | null>(null);

const random = (length: number) => getRandomBytes(length);
const socket = (url: string) => new WebSocket(url) as unknown as RelaySocket;

/** The paired Macs as the keychain holds them; the background check reads
 *  them too. */
export async function readMacs(): Promise<MacList> {
  return parseMacList(await SecureStore.getItemAsync(STORE_KEY));
}

function writeMacs(list: MacList): Promise<void> {
  if (list.macs.length === 0) return SecureStore.deleteItemAsync(STORE_KEY);
  return SecureStore.setItemAsync(STORE_KEY, JSON.stringify(list), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

/** A connection to a paired Mac, for the app and the background check. */
export function connectionFor(
  paired: Paired,
  pairing?: { offerId: string; code: Uint8Array; name: string }
): RemoteConnection {
  const secretKey = fromBase64Url(paired.phoneSecret);
  return new RemoteConnection({
    relay: paired.relay,
    daemonId: paired.daemonId,
    daemonKey: fromBase64Url(paired.daemonKey),
    phone: { secretKey, publicKey: publicKeyOf(secretKey) },
    ...(pairing === undefined ? {} : { pairing }),
    createWebSocket: socket,
    random,
  });
}

export function RemoteProvider({ children }: { children: ReactNode }) {
  const [loaded, setLoaded] = useState(false);
  const [list, setList] = useState<MacList>(EMPTY);
  const paired = activeMac(list);
  const [status, setStatus] = useState<RemoteStatus>({ kind: 'stopped' });
  const [settled, setSettled] = useState<SettledStatus | null>(null);
  const [connection, setConnection] = useState<RemoteConnection | null>(null);
  const [missed, setMissed] = useState(0);
  const listeners = useRef(new Set<(event: CoreEvent) => void>());
  // The latest list for callbacks that must not change identity.
  const listRef = useRef(list);
  listRef.current = list;

  useEffect(() => {
    void readMacs().then((stored) => {
      setList(stored);
      const mac = activeMac(stored);
      if (mac !== null) setConnection(connectionFor(mac));
      setLoaded(true);
      mark('keychain');
    });
  }, []);

  // One JSON-RPC client per connection, carried in its `rpc` frames.
  const client = useMemo(
    () =>
      connection === null
        ? null
        : new CoreClient({ send: (text) => connection.sendRpc(text) }),
    [connection]
  );

  // One live connection at a time. Each session the relay opens is a new
  // connection on the core, so events are subscribed to again on every
  // ready; calls riding a session that ended fail at once.
  useEffect(() => {
    if (connection === null || client === null) return;
    const offRpc = connection.onRpc((text) => client.receive(text));
    const offEvents = client.onEvent((event) => {
      for (const listener of listeners.current) listener(event);
    });
    const listen = () =>
      void client.call('events.subscribe', { snapshot: false }).catch(() => {
        // A refused or lost subscribe only costs live updates; pulling
        // to refresh still works.
      });
    // Subscribed again first, so the reads that follow miss nothing.
    const offMissed = client.onMissed(() => {
      listen();
      setMissed((n) => n + 1);
    });
    setSettled(null);
    const onStatus = (next: RemoteStatus) => {
      setStatus(next);
      setSettled((last) => nextSettled(last, next));
      if (next.kind === 'ready') mark('relay-ready');
      if (next.kind === 'ready') listen();
      else client.fail(new Error('The connection to your Mac was lost.'));
    };
    const offStatus = connection.onStatus(onStatus);
    // A connection pairing just handed over is ready already, so it never
    // says so again: subscribe for it now.
    onStatus(connection.current());
    connection.start();
    // iOS passes through `inactive` whenever something covers the app for a
    // moment; only `background` means it has gone.
    const app = AppState.addEventListener('change', (state) => {
      if (state === 'active') connection.setActive(true);
      else if (state === 'background') connection.setActive(false);
    });
    return () => {
      app.remove();
      offStatus();
      offEvents();
      offMissed();
      offRpc();
      connection.stop();
    };
  }, [connection, client]);

  const subscribe = useCallback((listener: (event: CoreEvent) => void) => {
    listeners.current.add(listener);
    return () => {
      listeners.current.delete(listener);
    };
  }, []);

  const pair = useCallback(
    async (offer: PairingOffer, deviceName: string): Promise<void> => {
      if (offer.version !== 2)
        throw new Error(
          'That code is from an older Dispatch. Update Dispatch on your Mac and show a new code in Dispatch › Settings › iPhone.'
        );
      const next: Paired = {
        relay: offer.relay,
        daemonId: offer.daemonId,
        daemonKey: toBase64Url(offer.daemonKey),
        daemonName: offer.name,
        phoneSecret: toBase64Url(random(32)),
      };
      const trial = connectionFor(next, {
        offerId: offer.offerId,
        code: offer.code,
        name: deviceName,
      });
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          off();
          trial.stop();
          reject(new Error('Your Mac did not answer. Is Dispatch running?'));
        }, 20_000);
        const off = trial.onStatus((s) => {
          if (s.kind === 'ready') {
            clearTimeout(timer);
            off();
            resolve();
          } else if (s.kind === 'refused' || s.kind === 'offline') {
            clearTimeout(timer);
            off();
            trial.stop();
            reject(
              new Error(
                s.kind === 'offline'
                  ? 'Your Mac is not online. Start Dispatch there and try again.'
                  : refusalText(s.reason)
              )
            );
          }
        });
        trial.start();
      });
      // Paired: keep the keys beside any other Mac's, and keep this very
      // connection.
      const updated = addMac(listRef.current, next);
      await writeMacs(updated);
      setList(updated);
      setConnection(trial);
    },
    []
  );

  const switchTo = useCallback(async (daemonId: string) => {
    const updated = selectMac(listRef.current, daemonId);
    const mac = activeMac(updated);
    if (mac === null || updated.active === listRef.current.active) return;
    await writeMacs(updated);
    setList(updated);
    setStatus({ kind: 'stopped' });
    setConnection(connectionFor(mac));
  }, []);

  const forget = useCallback(async (daemonId?: string) => {
    const current = listRef.current;
    const id = daemonId ?? current.active;
    if (id === null) return;
    const updated = removeMac(current, id);
    await writeMacs(updated);
    setList(updated);
    if (updated.active !== current.active) {
      const mac = activeMac(updated);
      setStatus({ kind: 'stopped' });
      setConnection(mac === null ? null : connectionFor(mac));
    }
  }, []);

  const retry = useCallback(() => connection?.retryNow(), [connection]);

  const value = useMemo<RemoteValue>(
    () => ({
      loaded,
      paired,
      macs: list.macs,
      status,
      settled,
      client,
      missed,
      subscribe,
      pair,
      switchTo,
      forget,
      retry,
    }),
    [
      loaded,
      paired,
      list.macs,
      status,
      settled,
      client,
      missed,
      subscribe,
      pair,
      switchTo,
      forget,
      retry,
    ]
  );
  return (
    <RemoteContext.Provider value={value}>{children}</RemoteContext.Provider>
  );
}

export function useRemote(): RemoteValue {
  const value = useContext(RemoteContext);
  if (value === null) throw new Error('useRemote outside RemoteProvider');
  return value;
}

/** One line for the connection, as a person reads it. */
export function statusText(status: RemoteStatus): string {
  switch (status.kind) {
    case 'ready':
      return `Connected to ${status.name}`;
    case 'connecting':
      return 'Connecting…';
    case 'offline':
      return 'Your Mac is offline';
    case 'refused':
      return refusalText(status.reason);
    case 'error':
      return 'Can’t reach your Mac';
    case 'stopped':
      return 'Not connected';
  }
}
