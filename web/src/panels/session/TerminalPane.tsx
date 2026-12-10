// The session's terminals in the dock: its own (when the core holds it) and
// the shells opened in its folder (`<session>.shell.<n>`), as tabs. `+` opens
// another shell; closing a shell's tab kills it. Drawn by the Terminal
// panel's xterm, attached to the core's PTY.
import { PlusIcon, XIcon } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useState } from 'react';

import { Empty } from '@/components/Empty';
import { StateDot } from '@/components/session-state';
import { call, useList } from '@/core/store';
import { cn } from '@/lib/utils';
import { IconButton } from '@/ui/ai/icon-button';
import { Button } from '@/ui/button';

import { isShellOf, nextShellName, type Session, type Terminal } from '../sessions/model';

const XTerm = lazy(() => import('../terminal/XTerm'));

const label = (s: Session, t: Terminal) =>
  t.id === s.terminal ? 'Session' : `Shell ${(t.name ?? '').split('.').at(-1)}`;

export function TerminalPane({ session: s }: { session: Session }) {
  const all = useList<Terminal>('terminals');
  const tabs = useMemo(
    () => all.filter((t) => t.id === s.terminal || (isShellOf(s.id, t) && t.state !== 'ended')),
    [all, s.id, s.terminal]
  );
  const [active, setActive] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const shown = tabs.find((t) => t.id === active) ?? tabs.at(-1) ?? null;
  useEffect(() => setErr(null), [s.id]);

  const open = async () => {
    try {
      const t = await call('terminal.run', { cwd: s.cwd ?? null, name: nextShellName(s.id, all) });
      setActive(t.id);
      setErr(null);
    } catch (e) {
      setErr(`No shell: ${e}`);
    }
  };
  const kill = (t: Terminal) => void call('terminal.kill', { terminal: t.id }).catch(() => {});

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-0.5 px-1.5" role="tablist" aria-label="Terminals">
        {tabs.map((t) => (
          <div
            key={t.id}
            role="tab"
            aria-selected={t.id === shown?.id}
            data-terminal-tab={t.id}
            tabIndex={0}
            onClick={() => setActive(t.id)}
            onKeyDown={(e) => e.key === 'Enter' && setActive(t.id)}
            className={cn(
              'group/tab text-muted-foreground hover:text-foreground flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] pr-1 pl-2 text-[12px] whitespace-nowrap',
              t.id === shown?.id && 'bg-surface-active text-foreground'
            )}
          >
            <StateDot state={t.state === 'ended' ? 'ended' : (t.status?.state ?? 'idle')} className="size-1.5" />
            {label(s, t)}
            {t.id !== s.terminal ? (
              <button
                type="button"
                aria-label={`Close ${label(s, t)}`}
                className="hover:bg-surface-control rounded-[4px] p-0.5 opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100"
                onClick={(e) => {
                  e.stopPropagation();
                  kill(t);
                }}
              >
                <XIcon className="size-3" />
              </button>
            ) : (
              <span className="w-1" />
            )}
          </div>
        ))}
        {s.state !== 'ended' && (
          <IconButton label="New shell in its folder" className="size-6" onClick={() => void open()}>
            <PlusIcon />
          </IconButton>
        )}
        <span className="text-muted-foreground font-book ml-auto min-w-0 truncate pl-2 font-mono text-[11px]">
          {shown?.cwd ?? s.cwd}
        </span>
      </div>
      {err && <p className="text-state-failed font-book px-3 text-[12px]">{err}</p>}
      {shown ? (
        <div className="min-h-0 flex-1 px-2 pb-1">
          <Suspense fallback={null}>
            <XTerm key={shown.id} terminal={shown.id} live={shown.state === 'live'} />
          </Suspense>
        </div>
      ) : (
        <Empty className="m-auto flex flex-col items-center gap-2">
          No terminal.
          {s.state !== 'ended' && (
            <Button size="sm" variant="ghost" onClick={() => void open()}>
              Open a shell in its folder
            </Button>
          )}
        </Empty>
      )}
    </div>
  );
}
