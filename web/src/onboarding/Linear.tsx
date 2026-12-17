// Setup's Linear page: one Connect button; while Linear waits for the
// browser, the link to open again or copy; then the workspace Linear picked.
// Projects are linked to teams later, in Settings › Linear.
import { WaypointsIcon } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import type { CoreMethods } from '@/core/methods.gen';
import { call, useCoreState } from '@/core/store';
import { signInWith } from '@/lib/outside';
import { LinearWaiting } from '@/panels/settings/LinearWaiting';
import { why } from '@/panels/settings/parts';
import { openOutside } from '@/shell/outside';
import { ShimmerLabel } from '@/ui/ai/shimmer';
import { Button } from '@/ui/button';

import { setMade } from './made';
import { Card, Doneness } from './steps';

type Who = CoreMethods['linear.whoami']['result'];

// How often Linear is asked whether the browser approved.
const WAITING_EVERY = 1_500;

export function Linear() {
  const live = useCoreState().state === 'connected';
  const [who, setWho] = useState<Who | null>(null);
  // The sign-in's link (the core gives it once), and whether the browser opened on it.
  const [link, setLink] = useState<{ url: string | null; opened: boolean }>({ url: null, opened: true });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const w = await call('linear.whoami', {});
      setWho(w);
      setMade({ linear: w.signedIn });
    } catch (e) {
      setError(why(e));
    }
  }, []);

  useEffect(() => {
    if (live) void refresh();
  }, [live, refresh]);
  useEffect(() => {
    if (!who?.waiting) return;
    const t = setInterval(() => void refresh(), WAITING_EVERY);
    return () => clearInterval(t);
  }, [who?.waiting, refresh]);

  const connect = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await signInWith(() => call('linear.signIn', {}), openOutside);
      setWho(r.who);
      setLink({ url: r.who.authorizeUrl ?? null, opened: r.opened });
    } catch (e) {
      setError(why(e));
    }
    setBusy(false);
  };

  return (
    <Card>
      <div className="flex items-center gap-5 p-5">
        <div className="bg-surface-secondary flex size-14 shrink-0 items-center justify-center rounded-[10px]">
          <WaypointsIcon className="text-muted-foreground size-7 stroke-[1.5]" />
        </div>
        <div className="min-w-0 flex-1">
          {!who && !error ? (
            <ShimmerLabel className="text-[13px] font-medium">Asking Linear…</ShimmerLabel>
          ) : who?.signedIn ? (
            <>
              <Doneness>Connected to {who.person?.organizationName ?? 'Linear'}</Doneness>
              {who.person?.name && (
                <p className="text-muted-foreground font-book mt-0.5 px-1 text-[12px]">
                  As {who.person.name}
                </p>
              )}
              <Button
                size="sm"
                variant="outline"
                className="mt-3"
                disabled={busy}
                onClick={() => void connect()}
              >
                Switch workspace
              </Button>
            </>
          ) : who?.waiting ? (
            <>
              <div className="text-[13px] font-medium">
                {link.opened ? 'Approve Dispatch in your browser' : 'Your browser did not open'}
              </div>
              <p className="text-muted-foreground font-book mt-1 text-[12px]">
                {link.opened ? 'Linear uses the workspace open there.' : 'Open the link to approve Dispatch.'}
              </p>
              <div className="mt-3 flex gap-2">
                <LinearWaiting url={who.authorizeUrl ?? link.url} restart={() => void connect()} size="sm" />
              </div>
            </>
          ) : (
            <>
              <div className="text-[13px] font-medium">Sync tasks with Linear</div>
              {who?.failure && (
                <p className="text-muted-foreground font-book mt-1 text-[12px]">
                  The last sign-in did not finish: {who.failure}.
                </p>
              )}
              <Button size="sm" className="mt-3" disabled={!live || busy} onClick={() => void connect()}>
                {busy ? 'Opening Linear…' : 'Connect Linear'}
              </Button>
            </>
          )}
          {error && <p className="text-red font-book mt-2 text-[12px]">{error}</p>}
        </div>
      </div>
    </Card>
  );
}
