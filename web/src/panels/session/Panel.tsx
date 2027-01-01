// One session: an agent's in a terminal the core holds, or a Claude Code or
// Codex session attached over MCP. Its facts, its follow-ups, a box that
// writes to its agent (`message.send` to its address), and the dock of panes
// beside it (`Dock.tsx`): its terminals first. Opened with
// `show('session', { session })`; `pane` brings one of its panes to the front.
import { CircleAlertIcon } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';

import { Empty } from '@/components/Empty';
import { OwnFollowups } from '@/components/followups';
import { useLinking } from '@/components/links';
import { StateDot, stateTone } from '@/components/session-state';
import { call, useCoreState, useList } from '@/core/store';
import { cn } from '@/lib/utils';
import { useComposer } from '@/lib/composer';
import { sessionName } from '@/lib/names';
import { PanelHeader } from '@/shell/layout';
import { show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { PromptBar } from '@/ui/ai/prompt-bar';

import { Dock, DockToggles } from './Dock';
import { setDock as setDockOf, useDock } from './dock-store';
import { front, type PaneId, PANES } from './panes';
import { Progress } from './ProgressSections';
import { ago, type Session, waitingOn } from '../sessions/model';

/** The session to show: the one asked for, else the last one shown. */
function useTarget(): string | undefined {
  const args = usePanelArgs<{ session?: string }>('session');
  const [last] = useState(() => localStorage.getItem('session.last') ?? undefined);
  useEffect(() => {
    if (args.session) localStorage.setItem('session.last', args.session);
  }, [args.session]);
  return args.session ?? last;
}

function Prop({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-7 items-center gap-2">
      <div className="text-muted-foreground font-book w-[76px] shrink-0 text-[12px]">{label}</div>
      <div className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px]">{children}</div>
    </div>
  );
}

const mono = (s: string) => (
  <span className="font-book min-w-0 truncate font-mono text-[12px]" title={s}>
    {s}
  </span>
);

export default function SessionPage() {
  const frame = useFrame();
  const core = useCoreState();
  const id = useTarget();
  const sessions = useList<Session>('sessions');
  const s = sessions.find((x) => x.id === id);
  const { draft, setDraft, sending, said, send: deliver } = useComposer(id);
  const [dock, setDock] = useDock(id);
  const args = usePanelArgs<{ session?: string; pane?: PaneId }>('session');
  useEffect(() => {
    const { session, pane } = args;
    if (session && pane && PANES.includes(pane)) setDockOf(session, (d) => front(d, pane));
  }, [args]);

  const linking = useLinking();

  const title = s ? sessionName(s) : 'Session';
  const ended = s?.state === 'ended';

  const send = async () => {
    if (!s) return;
    await deliver(async (text) => {
      await call('message.send', { to: [s.address], body: text });
      return { ok: true, text: 'Sent.' };
    });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden}>
        <nav aria-label="Where" className="text-muted-foreground flex min-w-0 items-center gap-1 pl-1">
          <button type="button" className="hover:text-foreground shrink-0 font-medium" onClick={() => show('sessions')}>
            Sessions
          </button>
          <span aria-hidden>›</span>
          <span className="text-foreground truncate">{title}</span>
        </nav>
        <div data-tauri-drag-region className="h-full flex-1" />
        {s && <DockToggles session={s.id} dock={dock} setDock={setDock} />}
        {s && (
          <span className={cn('font-book flex shrink-0 items-center gap-1.5 pr-1 text-[12px]', stateTone(s.state).ink)}>
            <StateDot state={s.state} className="size-1.5" />
            {s.state ?? '—'}
          </span>
        )}
      </PanelHeader>
      {core.state !== 'connected' ? (
        <Empty className="m-auto">Connecting…</Empty>
      ) : !id ? (
        <Empty className="m-auto">No session.</Empty>
      ) : !s ? (
        <Empty className="m-auto">Not found.</Empty>
      ) : (
        <div className="shadow-hairline-top flex min-h-0 flex-1">
          <div className="flex min-w-[320px] flex-1 flex-col">
            <main className="mx-auto flex w-full max-w-[720px] min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-4 py-3">
              <Prop label="Agent">{mono(s.client ?? s.kind)}</Prop>
              {s.cwd && <Prop label="Folder">{mono(s.cwd)}</Prop>}
              <Prop label="Started">
                <span className="font-book tabular-nums">{ago(s.startedAtMs) || '—'}</span>
              </Prop>
              {waitingOn(s) && (
                <Prop label="Waiting on">
                  <span className="text-state-waiting">{waitingOn(s)}</span>
                </Prop>
              )}
              {s.status?.message && <Prop label="Says">{s.status.message}</Prop>}
              <Prop label="Address">{mono(s.address)}</Prop>
              <Progress session={s} />
              <div className="pt-1">
                <OwnFollowups session={s.id} />
              </div>
            </main>
            <div className="mx-auto flex w-full max-w-[720px] flex-col gap-1.5 px-4 pt-1 pb-3">
              {said && (
                <div
                  className={cn(
                    'font-book flex items-start gap-1.5 text-[12px]',
                    said.ok ? 'text-muted-foreground' : 'text-state-failed'
                  )}
                >
                  {!said.ok && <CircleAlertIcon className="mt-[2px] size-3.5 shrink-0" />}
                  {said.text}
                </div>
              )}
              {!ended && (
                <PromptBar
                  value={draft}
                  onChange={setDraft}
                  onSubmit={() => void send()}
                  disabled={sending}
                  placeholder="Message"
                  ariaLabel="Message the session's agent"
                  {...linking}
                />
              )}
            </div>
          </div>
          <Dock session={s} dock={dock} setDock={setDock} />
        </div>
      )}
    </div>
  );
}
