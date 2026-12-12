// The panes beside a session's page, like Claude Code's side panes: a header
// toggle opens one in front, the strip switches and closes them, the left edge
// resizes the dock (one width for every session). Which are open is kept per
// session (`panes.ts`).
import { GlobeIcon, ListTodoIcon, MessagesSquareIcon, SmartphoneIcon, SquareTerminalIcon, XIcon } from 'lucide-react';
import { type ComponentType, useEffect, useState } from 'react';

import { cn } from '@/lib/utils';
import { ResizeEdge, useWidth } from '@/shell/layout';
import { IconButton } from '@/ui/ai/icon-button';

import type { Session } from '../sessions/model';
import { BrowserPane } from './BrowserPane';
import { close, type Dock as DockState, type PaneId, parse, toggle } from './panes';
import { SideChatPane } from './SideChatPane';
import { SimulatorPane } from './SimulatorPane';
import { TasksPane } from './TasksPane';
import { TerminalPane } from './TerminalPane';
import { Tip } from './tip';

type Pane = { id: PaneId; title: string; icon: ComponentType<{ className?: string }>; body: ComponentType<{ session: Session; visible: boolean }> };

/** The panes this build has, in toggle order. */
export const AVAILABLE: Pane[] = [
  { id: 'terminal', title: 'Terminal', icon: SquareTerminalIcon, body: TerminalPane },
  { id: 'browser', title: 'Browser', icon: GlobeIcon, body: BrowserPane },
  { id: 'sidechat', title: 'Side chat', icon: MessagesSquareIcon, body: SideChatPane },
  { id: 'tasks', title: 'Tasks', icon: ListTodoIcon, body: TasksPane },
  { id: 'simulator', title: 'Simulator', icon: SmartphoneIcon, body: SimulatorPane },
];

const key = (session: string) => `session.panes.${session}`;

/** The dock's state for one session, kept per viewer. */
export function useDock(session: string | undefined) {
  const [dock, setDock] = useState<DockState>(() => parse(session ? localStorage.getItem(key(session)) : null));
  useEffect(() => setDock(parse(session ? localStorage.getItem(key(session)) : null)), [session]);
  const set = (f: (d: DockState) => DockState) =>
    setDock((d) => {
      const n = f(d);
      if (session)
        try {
          localStorage.setItem(key(session), JSON.stringify(n));
        } catch {}
      return n;
    });
  return [dock, set] as const;
}

/** The header's pane toggles. */
export function DockToggles({ dock, onToggle }: { dock: DockState; onToggle: (p: PaneId) => void }) {
  return (
    <span className="flex items-center gap-0.5">
      {AVAILABLE.map((p) => (
        <Tip key={p.id} label={p.title}>
        <IconButton
          label={dock.active === p.id ? `Hide ${p.title}` : `Show ${p.title}`}
          active={dock.open.includes(p.id)}
          data-pane-toggle={p.id}
          aria-pressed={dock.active === p.id}
          className={cn(dock.active === p.id && 'bg-surface-control')}
          onClick={() => onToggle(p.id)}
        >
          <p.icon />
        </IconButton>
        </Tip>
      ))}
    </span>
  );
}

export function Dock({
  session,
  dock,
  setDock,
}: {
  session: Session;
  dock: DockState;
  setDock: (f: (d: DockState) => DockState) => void;
}) {
  const [width, setWidth, reset] = useWidth('session.panes.width', 520, 320, 1100);
  const open = AVAILABLE.filter((p) => dock.open.includes(p.id));
  if (open.length === 0 || !dock.active) return null;
  return (
    <aside
      aria-label="Panes"
      data-dock
      className="border-border-subtle relative flex shrink-0 flex-col border-l-[0.5px]"
      style={{ width }}
    >
      <ResizeEdge side="left" width={width} onWidth={setWidth} onReset={reset} />
      <div className="shadow-hairline-bottom flex h-8 shrink-0 items-center gap-0.5 px-1.5" role="tablist" aria-label="Panes">
        {open.map((p) => (
          <Tip key={p.id} label={p.title}>
          <div
            role="tab"
            tabIndex={0}
            aria-selected={dock.active === p.id}
            aria-label={p.title}
            data-pane-tab={p.id}
            onClick={() => setDock((d) => ({ ...d, active: p.id }))}
            onKeyDown={(e) => e.key === 'Enter' && setDock((d) => ({ ...d, active: p.id }))}
            className={cn(
              'group/tab text-muted-foreground hover:text-foreground flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] pr-1 pl-2 text-[12px] whitespace-nowrap font-medium',
              dock.active === p.id && 'text-foreground'
            )}
          >
            <p.icon className="size-3.5" />
            <button
              type="button"
              aria-label={`Close ${p.title}`}
              className="hover:bg-surface-control rounded-[4px] p-0.5 opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100"
              onClick={(e) => {
                e.stopPropagation();
                setDock((d) => close(d, p.id));
              }}
            >
              <XIcon className="size-3" />
            </button>
          </div>
          </Tip>
        ))}
      </div>
      {/* Every open pane stays mounted (a terminal keeps its attachment); only the front one shows. */}
      {open.map((p) => (
        <div key={p.id} className={cn('min-h-0 flex-1', dock.active !== p.id && 'hidden')}>
          <p.body session={session} visible={dock.active === p.id} />
        </div>
      ))}
    </aside>
  );
}

export { toggle };
