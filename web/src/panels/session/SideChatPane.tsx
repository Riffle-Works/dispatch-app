// A second conversation beside a session: Claude Code resumes a fork of its
// transcript (`--fork-session`, plan mode), so it knows what the session knows
// and never writes to it. Opening the pane starts it; closing ends it.
import { lazy, Suspense, useEffect, useRef, useState } from 'react';

import { Empty } from '@/components/Empty';
import { call, useList } from '@/core/store';
import { Spinner } from '@/ui/spinner';

import type { Session, Terminal } from '../sessions/model';
import { claudeId, sideCommand, sideName } from './sidechat';

const TerminalView = lazy(() => import('../terminal/TerminalView'));

export function SideChatPane({ session: s }: { session: Session; visible: boolean }) {
  const all = useList<Terminal>('terminals');
  const live = all.find((t) => t.name === sideName(s.id) && t.state !== 'ended');
  const [id, setId] = useState<string | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const started = useRef<string | null>(null);

  useEffect(() => {
    setId(undefined);
    call('session.tasks', { session: s.id })
      .then((l) => setId(claudeId(l.transcript)))
      .catch(() => setId(null));
  }, [s.id]);

  // Start the fork once the session's id is known and none runs yet.
  useEffect(() => {
    if (!id || live || started.current) return;
    started.current = 'starting';
    call('terminal.run', { command: sideCommand(id), cwd: s.cwd ?? null, name: sideName(s.id) })
      .then((t) => {
        started.current = t.id;
      })
      .catch((e) => {
        started.current = null;
        setErr(String(e));
      });
  }, [id, live, s.id, s.cwd]);

  // Closing the pane ends the fork it started.
  useEffect(
    () => () => {
      const t = started.current;
      if (t && t !== 'starting') void call('terminal.kill', { terminal: t }).catch(() => {});
    },
    []
  );

  if (err) return <Empty className="m-auto text-state-failed">{err}</Empty>;
  if (id === null) return <Empty className="m-auto">No transcript.</Empty>;
  if (!live)
    return (
      <Empty className="m-auto">
        <Spinner />
      </Empty>
    );
  return (
    <div className="h-full min-h-0 px-2 pt-1 pb-1">
      <Suspense fallback={null}>
        <TerminalView key={live.id} terminal={live.id} live={live.state === 'live'} />
      </Suspense>
    </div>
  );
}
