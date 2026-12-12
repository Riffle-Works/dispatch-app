// The iOS Simulator in the dock. Simulators are heavy, so it boots one only
// when power is pressed, reuses one already booted, shuts down what it booted
// when the pane closes or the session ends, and shows about a frame a second
// (`sim.screenshot`) only while the pane is in front. A click taps the device (`sim.tap`, through
// idb) when idb works here; otherwise the pane says what tapping needs. An
// address field opens URLs and deep links (`sim.openurl`). Agents drive the
// same device over MCP (`sim_*`).
import { LinkIcon, PowerIcon } from 'lucide-react';
import { type MouseEvent, useCallback, useEffect, useRef, useState } from 'react';

import { Empty } from '@/components/Empty';
import { call } from '@/core/store';
import type { CoreMethods } from '@/core/methods.gen';
import { IconButton } from '@/ui/ai/icon-button';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/ui/input-group';
import { NativeSelect, NativeSelectOption } from '@/ui/native-select';
import { Spinner } from '@/ui/spinner';

import type { Session } from '../sessions/model';
import { pointFor } from './sim';

type List = CoreMethods['sim.list']['result'];
type Shot = CoreMethods['sim.screenshot']['result'];

/** Boots without holding the app's core connection (`wait: false`), then
 *  polls the list until the device is up, three minutes at most. */
async function bootAndWait(udid: string, refresh: () => Promise<void>) {
  await call('sim.boot', { device: udid, wait: false });
  for (let i = 0; i < 90; i++) {
    const l = await call('sim.list', {});
    if (l.devices.some((d) => d.udid === udid && d.state === 'Booted')) return refresh();
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error('it did not finish booting in three minutes');
}

/** Shuts down the device a pane booted, if any. */
async function shutdownOurs(ours: { current: string | null }) {
  const udid = ours.current;
  ours.current = null;
  if (udid) await call('sim.shutdown', { device: udid }).catch(() => {});
}

export function SimulatorPane({ session: s, visible }: { session: Session; visible: boolean }) {
  const [list, setList] = useState<List | null>(null);
  const [picked, setPicked] = useState<string | null>(() => localStorage.getItem('session.sim.device'));
  const [shot, setShot] = useState<(Shot & { url: string }) | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [url, setUrl] = useState('');
  const img = useRef<HTMLImageElement>(null);
  // The device this pane booted, and so shuts down when it goes.
  const ours = useRef<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setList(await call('sim.list', {}));
    } catch (e) {
      setErr(String(e));
    }
  }, []);
  useEffect(() => {
    if (visible) void refresh();
  }, [visible, refresh]);

  const devices = list?.devices.filter((d) => d.runtime.startsWith('iOS')) ?? [];
  const device =
    devices.find((d) => d.state === 'Booted') ?? devices.find((d) => d.udid === picked) ?? devices[0];
  const booted = device?.state === 'Booted';

  // Shut down what this pane booted when it closes or its session ends.
  useEffect(() => () => void shutdownOurs(ours), []);
  useEffect(() => {
    if (s.state === 'ended') void shutdownOurs(ours).then(refresh);
  }, [s.state, refresh]);

  // About a frame a second while in front and booted; one in flight at a time.
  useEffect(() => {
    if (!visible || !booted || !device) return;
    let stop = false;
    const loop = async () => {
      while (!stop) {
        if (document.hidden) {
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }
        try {
          const s = await call('sim.screenshot', { device: device.udid, jpeg: true });
          if (!stop) {
            setShot({ ...s, url: `data:${s.mimeType};base64,${s.data}` });
            setErr((e) => (e === 'Tap needs idb.' ? e : null));
          }
        } catch (e) {
          if (!stop) setErr(String(e));
          await new Promise((r) => setTimeout(r, 2000));
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
    };
    void loop();
    return () => {
      stop = true;
    };
  }, [visible, booted, device?.udid]);

  const act = async (what: string, f: () => Promise<unknown>) => {
    setBusy(what);
    setErr(null);
    try {
      await f();
      await refresh();
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(null);
    }
  };

  const tap = (e: MouseEvent<HTMLImageElement>) => {
    if (!shot || !device || !img.current) return;
    if (!list?.input || !shot.scale) {
      setErr('Tap needs idb.');
      return;
    }
    const r = img.current.getBoundingClientRect();
    const p = pointFor(e.clientX, e.clientY, r, { width: shot.width, height: shot.height, scale: shot.scale });
    if (p) void call('sim.tap', { device: device.udid, x: p.x, y: p.y }).catch((x) => setErr(String(x)));
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1.5 px-2">
        <NativeSelect
          size="sm"
          aria-label="Simulator"
          value={device?.udid ?? ''}
          onChange={(e) => {
            setPicked(e.target.value);
            setShot(null);
            localStorage.setItem('session.sim.device', e.target.value);
          }}
          className="max-w-64"
        >
          {devices.map((d) => (
            <NativeSelectOption key={d.udid} value={d.udid}>
              {d.name} · {d.runtime}
              {d.state === 'Booted' ? ' · on' : ''}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        {device && (
          <IconButton
            label={booted ? `Shut down ${device.name}` : `Boot ${device.name}`}
            className="size-6"
            active={booted}
            disabled={busy !== null}
            onClick={() =>
              void act(booted ? 'Shutting down' : 'Booting', () =>
                booted
                  ? call('sim.shutdown', { device: device.udid }).then(() => {
                      ours.current = null;
                    })
                  : ((ours.current = device.udid), bootAndWait(device.udid, refresh))
              )
            }
          >
            {busy ? <Spinner /> : <PowerIcon />}
          </IconButton>
        )}
      </div>
      {booted && (
        <form
          className="shrink-0 px-2 pb-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            const u = url.trim();
            if (u) void act('Opening', () => call('sim.openurl', { device: device.udid, url: u }));
          }}
        >
          <InputGroup className="h-6">
            <InputGroupAddon>
              <LinkIcon aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="URL"
              aria-label="Open a URL on the simulator"
            />
          </InputGroup>
        </form>
        )}
      {err && <p className="text-state-failed font-book px-3 pb-1 text-[12px] [overflow-wrap:anywhere]">{err}</p>}
      {!list ? (
        <Empty className="m-auto">
          <Spinner />
        </Empty>
      ) : devices.length === 0 ? (
        <Empty className="m-auto">No simulators.</Empty>
      ) : !booted ? (
        <Empty className="m-auto">Off.</Empty>
      ) : !shot ? (
        <Empty className="m-auto">
          <Spinner />
        </Empty>
      ) : (
        <div className="flex min-h-0 flex-1 items-center justify-center p-3">
          <img
            ref={img}
            src={shot.url}
            alt={`${device.name}'s screen`}
            data-sim-frame
            draggable={false}
            onClick={tap}
            title={list.input ? undefined : 'View only: tap needs idb'}
            className="h-full max-h-full w-full cursor-pointer rounded-[10px] object-contain"
          />
        </div>
      )}
    </div>
  );
}
