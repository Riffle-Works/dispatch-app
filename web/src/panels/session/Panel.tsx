// One session the core knows but doesn't hold the terminal of: a Claude Code
// or Codex session attached over MCP. Its facts, its follow-ups, a box that
// writes to its agent (`message.send` to its address), and the dock of panes
// beside it (`Dock.tsx`): its terminals first. Opened with `show('session', { session })`.
import { CircleAlertIcon, SquareTerminalIcon } from 'lucide-react';
import { type ReactNode, useEffect, useState } from 'react';

import { Empty } from '@/components/Empty';
import { OwnFollowups } from '@/components/followups';
import { StateDot, stateTone } from '@/components/session-state';
import { call, useCoreState, useList } from '@/core/store';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { PromptBar } from '@/ui/ai/prompt-bar';
import { Button } from '@/ui/button';

import { Dock, DockToggles, toggle, useDock } from './Dock';
import { ago, nextShellName, type Session, type Terminal, waitingOn } from '../sessions/model';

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
  const terminals = useList<Terminal>('terminals');
  const s = sessions.find((x) => x.id === id);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [dock, setDock] = useDock(id);
  useEffect(() => setSaid(null), [id]);

  const title = s ? s.label || s.status?.message || s.client || s.id : 'Session';
  const ended = s?.state === 'ended';

  const send = async () => {
    const text = draft.trim();
    if (!s || text === '' || sending) return;
    setSending(true);
    setDraft('');
    try {
      await call('message.send', { to: [s.address], body: text });
      setSaid({ ok: true, text: 'Sent. It reads it on its next turn.' });
    } catch (e) {
      setDraft(text);
      setSaid({ ok: false, text: `Not sent: ${e}` });
    } finally {
      setSending(false);
    }
  };

  const shell = async () => {
    if (!s) return;
    try {
      await call('terminal.run', { cwd: s.cwd ?? null, name: nextShellName(s.id, terminals) });
      setDock((d) => (d.active === 'terminal' ? d : toggle(d, 'terminal')));
    } catch (e) {
      setSaid({ ok: false, text: `No shell: ${e}` });
    }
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
        {s && <DockToggles dock={dock} onToggle={(p) => setDock((d) => toggle(d, p))} />}
        {s && (
          <span className={cn('font-book flex shrink-0 items-center gap-1.5 pr-1 text-[12px]', stateTone(s.state).ink)}>
            <StateDot state={s.state} className="size-1.5" />
            {s.state ?? 'no status'}
          </span>
        )}
      </PanelHeader>
      {core.state !== 'connected' ? (
        <Empty className="m-auto">Waiting for the core…</Empty>
      ) : !id ? (
        <Empty className="m-auto">No session open.</Empty>
      ) : !s ? (
        <Empty className="m-auto">Session not found.</Empty>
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
              <div className="pt-1">
                <OwnFollowups session={s.id} />
              </div>
              <p className="text-muted-foreground font-book pt-3 text-[12px]">
                Its terminal belongs to {s.client ?? 'its app'}; Dispatch sees it over MCP.
              </p>
              <div className="pt-1">
                <Button size="sm" variant="ghost" onClick={() => void shell()} disabled={ended}>
                  <SquareTerminalIcon />
                  Open a shell here
                </Button>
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
                  placeholder="Message the agent"
                  ariaLabel="Message the session's agent"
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
