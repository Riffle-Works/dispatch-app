// The terminal pane (defaults/mods/terminal): one terminal the core holds,
// attached and typed into. It shows the terminal it was opened with
// (`show('terminal', {terminal})`, which is how a session opens its own),
// else the newest live one. Tabs along the top switch between live ones; +
// starts the person's shell in the project in view (the chevron picks
// another); a tab closes (its program ends) and is renamed (double-click).
import { ChevronDownIcon, HouseIcon, PlusIcon, XIcon } from 'lucide-react';
import { lazy, Suspense, useMemo, useState } from 'react';

import { labelColor } from '@/components/colors';
import { Empty } from '@/components/Empty';
import { StateDot } from '@/components/session-state';
import { useCoreState, useList, useProjects } from '@/core/store';
import { PanelHeader } from '@/shell/layout';
import { projectInView, show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { IconButton } from '@/ui/ai/icon-button';
import { Button } from '@/ui/button';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/ui/context-menu';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';
import { Input } from '@/ui/input';
import { Tabs, TabsList, TabsTrigger } from '@/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

import { Dock, DockToggles } from '../session/Dock';
import { useDock } from '../session/dock-store';
import type { Session, Terminal } from '../sessions/model';
import { defaultProject, nextTab, projectAt, tabTitle } from './model';
import { closeTerminal, newTerminal, renameTerminal, useTerminalNames } from './open';

const XTerm = lazy(() => import('./XTerm'));

export default function TerminalPanel() {
  const frame = useFrame();
  const core = useCoreState();
  const all = useList<Terminal>('terminals');
  const sessions = useList<Session>('sessions');
  const args = usePanelArgs<{ terminal?: string }>('terminal');
  const projects = useProjects();
  const names = useTerminalNames();
  const [renaming, setRenaming] = useState<string | null>(null);
  const live = useMemo(() => all.filter((t) => t.state === 'live'), [all]);
  const shown = all.find((t) => t.id === args.terminal || t.name === args.terminal) ?? live.at(-1) ?? null;
  // An ended terminal opened by name keeps its tab while it is shown.
  const tabs = shown && !live.includes(shown) ? [...live, shown] : live;
  const stateOf = useMemo(() => {
    const by = new Map(sessions.filter((s) => s.terminal).map((s) => [s.terminal!, s.state]));
    return (t: Terminal) => (t.state === 'ended' ? 'ended' : (by.get(t.id) ?? t.status?.state ?? null));
  }, [sessions]);
  // The agent in this terminal, with its panes: what its session page has.
  const session = shown && sessions.find((s) => s.terminal === shown.id);
  const [dock, setDock] = useDock(session?.id);
  const title = (t: Terminal) => tabTitle(t, names, projects);
  // The project in view: the one last opened anywhere, else the shown terminal's.
  const start = () =>
    void newTerminal(defaultProject(projects, [projectInView(), projectAt(projects, shown?.cwd)?.id]));
  const close = (t: Terminal) => {
    if (t === shown) show('terminal', { terminal: nextTab(tabs.map((x) => x.id), t.id) ?? undefined });
    if (t.state === 'live') void closeTerminal(t.id);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title={tabs.length === 0 ? 'Terminal' : undefined}>
        {tabs.length > 0 && (
          <Tabs
            value={shown?.id ?? null}
            onValueChange={(id) => show('terminal', { terminal: id })}
            className="min-w-0"
          >
            <TabsList className="max-w-full overflow-x-auto [scrollbar-width:none]">
              {tabs.map((t) =>
                renaming === t.id ? (
                  <Input
                    key={t.id}
                    autoFocus
                    aria-label="Name"
                    defaultValue={title(t)}
                    className="h-7 w-40"
                    onFocus={(e) => e.currentTarget.select()}
                    onBlur={(e) => {
                      renameTerminal(t.id, e.currentTarget.value);
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur();
                      if (e.key === 'Escape') setRenaming(null);
                    }}
                  />
                ) : (
                  <ContextMenu key={t.id}>
                    <ContextMenuTrigger className="group/tab relative flex shrink-0 items-center">
                      <TabsTrigger
                        value={t.id}
                        data-terminal-tab={t.id}
                        className="max-w-56 pr-6"
                        onDoubleClick={() => setRenaming(t.id)}
                      >
                        <StateDot state={stateOf(t)} className="size-1.5" />
                        <span className="truncate">{title(t)}</span>
                      </TabsTrigger>
                      <IconButton
                        label="Close"
                        className="absolute right-0.5 size-5 opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100"
                        onClick={() => close(t)}
                      >
                        <XIcon className="size-3" />
                      </IconButton>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                      <ContextMenuItem onClick={() => setRenaming(t.id)}>Rename</ContextMenuItem>
                      <ContextMenuItem onClick={() => close(t)}>Close</ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                )
              )}
            </TabsList>
          </Tabs>
        )}
        {core.state === 'connected' && (
          <div className="flex shrink-0 items-center">
            <Tooltip>
              <TooltipTrigger render={<IconButton label="New terminal" onClick={start} />}>
                <PlusIcon />
              </TooltipTrigger>
              <TooltipContent>New terminal</TooltipContent>
            </Tooltip>
            <DropdownMenu>
              <DropdownMenuTrigger render={<IconButton label="New terminal in…" className="w-4" />}>
                <ChevronDownIcon className="size-3" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-44">
                {projects
                  .filter((p) => p.path)
                  .map((p) => (
                    <DropdownMenuItem key={p.id} onClick={() => void newTerminal(p)}>
                      <span
                        className="mx-[3px] size-2 rounded-[3px]"
                        style={{ background: labelColor(p.name ?? p.id) }}
                      />
                      {p.name || 'Unnamed project'}
                    </DropdownMenuItem>
                  ))}
                {projects.some((p) => p.path) && <DropdownMenuSeparator />}
                <DropdownMenuItem onClick={() => void newTerminal()}>
                  <HouseIcon /> Home
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
        <div data-tauri-drag-region className="h-full flex-1" />
        {session && <DockToggles session={session.id} dock={dock} setDock={setDock} beside="terminal" />}
      </PanelHeader>
      {core.state !== 'connected' ? (
        <Empty className="m-auto">Waiting for the core…</Empty>
      ) : !shown ? (
        <div className="m-auto flex flex-col items-center gap-2">
          <Empty>No terminals.</Empty>
          <Button size="sm" variant="outline" onClick={start}>
            <PlusIcon /> New terminal
          </Button>
        </div>
      ) : (
        <>
          <div className="text-muted-foreground font-book shadow-hairline-bottom flex h-7 shrink-0 items-center gap-3 px-3 text-[11px]">
            <span className="text-foreground shrink-0 font-mono">{title(shown)}</span>
            <span className="min-w-0 truncate font-mono">{shown.cwd}</span>
            <span className="flex-1" />
            <span className="shrink-0 tabular-nums">
              {shown.state === 'live'
                ? 'Shift-Page Up or the wheel scrolls back'
                : `Ended${shown.exitCode != null ? `, exit ${shown.exitCode}` : ''}`}
            </span>
          </div>
          <div className="flex min-h-0 flex-1">
            <div className="min-h-0 min-w-0 flex-1 px-2 pt-1 pb-1">
              <Suspense fallback={null}>
                <XTerm key={shown.id} terminal={shown.id} live={shown.state === 'live'} />
              </Suspense>
            </div>
            {session && <Dock session={session} dock={dock} setDock={setDock} beside="terminal" />}
          </div>
        </>
      )}
    </div>
  );
}
