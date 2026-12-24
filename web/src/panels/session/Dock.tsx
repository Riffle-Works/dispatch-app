// The panes beside a session's page, like Claude Code's side panes: a header
// toggle opens one in front, the strip switches and closes them, the left edge
// resizes the dock (one width for every session). Which are open is kept per
// session (`dock-store.ts`).
import { GaugeIcon, GlobeIcon, ListTodoIcon, MessagesSquareIcon, SmartphoneIcon, SquareTerminalIcon, XIcon } from 'lucide-react';
import type { ComponentType } from 'react';

import { cn } from '@/lib/utils';
import { closeBrowser } from '@/shell/agent-browser';
import { ResizeEdge, useWidth } from '@/shell/layout';
import { IconButton } from '@/ui/ai/icon-button';

import type { Session } from '../sessions/model';
import { BrowserPane } from './BrowserPane';
import { close, type Dock as DockState, type PaneId, toggle } from './panes';
import { ProgressPane } from './ProgressSections';
import { SideChatPane } from './SideChatPane';
import { SimulatorPane } from './SimulatorPane';
import { TasksPane } from './TasksPane';
import { TerminalPane } from './TerminalPane';
import { Tip } from './tip';

type Pane = { id: PaneId; title: string; icon: ComponentType<{ className?: string }>; body: ComponentType<{ session: Session; visible: boolean }> };

/** The panes this build has, in toggle order. */
const PANES: Pane[] = [
  { id: 'terminal', title: 'Terminal', icon: SquareTerminalIcon, body: TerminalPane },
  { id: 'browser', title: 'Browser', icon: GlobeIcon, body: BrowserPane },
  { id: 'sidechat', title: 'Side chat', icon: MessagesSquareIcon, body: SideChatPane },
  { id: 'tasks', title: 'Tasks', icon: ListTodoIcon, body: TasksPane },
  { id: 'simulator', title: 'Simulator', icon: SmartphoneIcon, body: SimulatorPane },
];
const PROGRESS: Pane = { id: 'progress', title: 'Progress', icon: GaugeIcon, body: ProgressPane };

/** Beside a session's own terminal, how its work stands is a pane too; its
 *  page says it itself. */
const panesOf = (beside: 'page' | 'terminal') => (beside === 'terminal' ? [PROGRESS, ...PANES] : PANES);

type SetDock = (f: (d: DockState) => DockState) => void;
/** Closing the Browser pane closes its page, an agent's too. */
function closePane(session: string, setDock: SetDock, p: PaneId) {
  if (p === 'browser') closeBrowser(session);
  setDock((d) => close(d, p));
}

/** The header's pane toggles. */
export function DockToggles({
  session,
  dock,
  setDock,
  beside = 'page',
}: {
  session: string;
  dock: DockState;
  setDock: SetDock;
  beside?: 'page' | 'terminal';
}) {
  return (
    <span className="flex items-center gap-0.5">
      {panesOf(beside).map((p) => (
        <Tip key={p.id} label={p.title}>
        <IconButton
          label={dock.active === p.id ? `Hide ${p.title}` : `Show ${p.title}`}
          active={dock.open.includes(p.id)}
          data-pane-toggle={p.id}
          aria-pressed={dock.active === p.id}
          className={cn(dock.active === p.id && 'bg-surface-control')}
          onClick={() => (dock.active === p.id ? closePane(session, setDock, p.id) : setDock((d) => toggle(d, p.id)))}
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
  beside = 'page',
}: {
  session: Session;
  dock: DockState;
  setDock: SetDock;
  beside?: 'page' | 'terminal';
}) {
  const [width, setWidth, reset] = useWidth('session.panes.width', 520, 320, 1100);
  const open = panesOf(beside).filter((p) => dock.open.includes(p.id));
  // A pane this page lacks may be the one in front on the other.
  const front = open.some((p) => p.id === dock.active) ? dock.active : open.at(-1)?.id;
  if (!front) return null;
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
            aria-selected={front === p.id}
            aria-label={p.title}
            data-pane-tab={p.id}
            onClick={() => setDock((d) => ({ ...d, active: p.id }))}
            onKeyDown={(e) => e.key === 'Enter' && setDock((d) => ({ ...d, active: p.id }))}
            className={cn(
              'group/tab text-muted-foreground hover:text-foreground flex h-6 shrink-0 cursor-pointer items-center gap-1.5 rounded-[6px] pr-1 pl-2 text-[12px] whitespace-nowrap font-medium',
              front === p.id && 'text-foreground'
            )}
          >
            <p.icon className="size-3.5" />
            <button
              type="button"
              aria-label={`Close ${p.title}`}
              className="hover:bg-surface-control rounded-[4px] p-0.5 opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100"
              onClick={(e) => {
                e.stopPropagation();
                closePane(session.id, setDock, p.id);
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
        <div key={`${session.id}:${p.id}`} className={cn('min-h-0 flex-1', front !== p.id && 'hidden')}>
          <p.body
            // Its own terminal is already on screen there; the pane has its shells.
            session={beside === 'terminal' && p.id === 'terminal' ? { ...session, terminal: null } : session}
            visible={front === p.id}
          />
        </div>
      ))}
    </aside>
  );
}
