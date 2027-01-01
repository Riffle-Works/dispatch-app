// Setup › Permissions: each macOS permission Dispatch uses, read live. Allow…
// asks macOS (or opens the System Settings pane where it is turned on) and
// shows the spotlight coach over the screen, pointing at what to click.
// The page polls the permission (and reads it again when this window comes
// back to the front) and, once it reads granted, closes the coach and brings
// this window back. Full Disk Access granted while Dispatch runs reaches only
// new processes: Relaunch quits and reopens it, and setup resumes here.
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { BellIcon, HardDriveIcon } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { inTauri, useProjects } from '@/core/store';
import { onWindows } from '@/lib/platform';
import { why } from '@/panels/settings/parts';
import { ShimmerLabel } from '@/ui/ai/shimmer';
import { Badge } from '@/ui/badge';
import { Button } from '@/ui/button';

import { setMade, useMade } from './made';
import {
  coachFor,
  type Grant,
  grantOf,
  isGuarded,
  type Permission,
  type Permissions as Perms,
} from './model';
import { Card, Doneness, Item } from './steps';

const IDLE_MS = 2_000;
const COACHING_MS = 700;
/** The coach gives up after this long, so it never sits over the screen. */
const COACH_MAX_MS = 180_000;

const unknown: Perms = { notifications: 'unknown', fullDiskAccess: 'unknown', bundleId: null };

export function Permissions() {
  const [perms, setPerms] = useState<Perms | null>(null);
  const [coaching, setCoaching] = useState<Permission | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const since = useRef(0);
  const projects = useProjects();
  const scanned = useMade().scan;
  const guardedPaths = new Set(scanned?.repos.filter((r) => r.guarded).map((r) => r.path));
  const guarded = projects.filter((p) => p.path && (isGuarded(p.path) || guardedPaths.has(p.path)));

  const stop = useCallback((focus: boolean) => {
    setCoaching(null);
    if (inTauri) void invoke('coach_hide', { focus }).catch(() => {});
  }, []);

  // Read the permissions now and then; often while the coach is up.
  useEffect(() => {
    let live = true;
    const read = () =>
      void invoke<Perms>('permissions_status')
        .then((p) => live && setPerms(p))
        .catch(() => live && setPerms(unknown));
    read();
    const t = setInterval(read, coaching ? COACHING_MS : IDLE_MS);
    // Back from System Settings: read now, not at the next tick.
    const off = inTauri
      ? getCurrentWindow().onFocusChanged(({ payload }) => payload && read())
      : Promise.resolve(() => {});
    return () => {
      live = false;
      clearInterval(t);
      void off.then((f) => f());
    };
  }, [coaching]);

  // Granted: the coach goes and this window comes back. Too long: it goes.
  useEffect(() => {
    if (!coaching || !perms) return;
    if (grantOf(perms, coaching) === 'granted') stop(true);
    else if (Date.now() - since.current > COACH_MAX_MS) stop(false);
  }, [perms, coaching, stop]);
  useEffect(() => () => stop(false), [stop]);
  useEffect(() => {
    if (!perms) return;
    setMade({
      notifications: perms.notifications === 'granted' || confirmed,
      disk: perms.fullDiskAccess === 'granted',
    });
  }, [perms, confirmed]);

  const allow = async (kind: Permission) => {
    setError(null);
    try {
      let now: Grant = perms ? grantOf(perms, kind) : 'unknown';
      if (kind === 'notifications' && now !== 'denied') {
        now = await invoke<Grant>('permission_request', { kind });
        if (now === 'granted') return setPerms((p) => p && { ...p, notifications: now });
      }
      // Windows never asks: its settings page is open, with nothing to point at.
      if (onWindows) return void (await invoke('settings_open', { kind }));
      const r = perms?.responsible;
      const spec = coachFor(kind, now, kind === 'full-disk-access' && r && !r.own ? r.name : undefined);
      if (spec.target === 'settings') await invoke('settings_open', { kind });
      since.current = Date.now();
      setCoaching(kind);
      await invoke('coach_show', { spec });
    } catch (e) {
      setError(why(e));
      stop(false);
    }
  };

  const relaunch = () => void invoke('app_relaunch').catch((e) => setError(why(e)));

  const n = perms?.notifications ?? 'unknown';
  const d = perms?.fullDiskAccess ?? 'unknown';
  // An unbundled dev build cannot read notifications: the person says so.
  const notifUnknown = n === 'unknown';
  return (
    <div className="flex flex-col gap-3">
      <Card>
        <Item
          icon={<BellIcon />}
          label="Notifications"
          badge={<Need />}
          about="When an agent needs you."
          below={coaching === 'notifications' && <Waiting onStop={() => stop(true)} />}
        >
          <State
            grant={confirmed && notifUnknown ? 'granted' : n}
            busy={coaching === 'notifications'}
            onAllow={() => void allow('notifications')}
            extra={
              notifUnknown &&
              !confirmed && (
                <Button size="sm" variant="ghost" onClick={() => (setConfirmed(true), stop(true))}>
                  I allowed it
                </Button>
              )
            }
          />
        </Item>
        {!onWindows && <Item
          icon={<HardDriveIcon />}
          label="Full Disk Access"
          badge={guarded.length ? <Need /> : <Optional />}
          about={
            guarded.length
              ? `Needed for ${guarded
                  .map((p) => p.name || 'Unnamed project')
                  .slice(0, 3)
                  .join(', ')}.`
              : 'Not needed for your projects.'
          }
          below={
            <>
              {perms?.responsible && !perms.responsible.own && d !== 'granted' && (
                <div className="text-muted-foreground font-book mt-2 ml-11 text-[11.5px] leading-[1.45]">
                  macOS checks {perms.responsible.name}, not Dispatch.
                </div>
              )}
              {coaching === 'full-disk-access' && <Waiting onStop={() => stop(true)} />}
            </>
          }
        >
          <State
            grant={d}
            busy={coaching === 'full-disk-access'}
            onAllow={() => void allow('full-disk-access')}
          />
          {d === 'granted' && perms?.relaunch && (
            <Button size="sm" onClick={relaunch}>
              Relaunch to apply
            </Button>
          )}
        </Item>}
        {error && <div className="text-red font-book px-4 py-2 text-[12px]">{error}</div>}
      </Card>
    </div>
  );
}

const Need = () => (
  <Badge variant="secondary" className="text-primary h-5 px-1.5 text-[11px]">
    Recommended
  </Badge>
);
const Optional = () => (
  <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
    Optional
  </Badge>
);

function State({
  grant,
  busy,
  onAllow,
  extra,
}: {
  grant: Grant;
  busy: boolean;
  onAllow: () => void;
  extra?: ReactNode;
}) {
  if (grant === 'granted') return <Doneness>Allowed</Doneness>;
  return (
    <>
      {extra}
      <Button
        size="sm"
        variant={grant === 'denied' ? 'outline' : 'default'}
        disabled={busy}
        onClick={onAllow}
      >
        {grant === 'denied' ? 'Open Settings…' : 'Allow…'}
      </Button>
    </>
  );
}

function Waiting({ onStop }: { onStop: () => void }) {
  return (
    <div className="bg-surface-secondary mt-3 ml-11 flex items-center gap-2 rounded-[8px] px-3 py-2">
      <ShimmerLabel className="flex-1 text-[12px]">Follow the highlight</ShimmerLabel>
      <Button size="xs" variant="ghost" onClick={onStop}>
        Stop
      </Button>
    </div>
  );
}
