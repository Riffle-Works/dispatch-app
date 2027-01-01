// The terminal panel, at the window's right beside any page: the person's own
// shells and the commands they ran, as tabs. An agent's terminal is on its
// session's page. Hiding it ends nothing; closing a tab ends its program.
import { ChevronDownIcon, HouseIcon, PanelRightCloseIcon, PlusIcon, XIcon } from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';

import { Empty } from '@/components/Empty';
import { ProjectMark } from '@/components/project-color';
import { StateDot } from '@/components/session-state';
import { useCoreState, useProjects } from '@/core/store';
import { projectInView } from '@/shell/nav';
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

import type { Terminal } from '../sessions/model';
import { stateOf } from './commands';
import { defaultProject, isShell, projectAt, tabsOf, tabTitle } from './model';
import {
  closeTerminal,
  hideTerminals,
  newTerminal,
  pickTerminal,
  renameTerminal,
  useTerminalNames,
  useTerminalPanel,
  useTerminals,
} from './open';

const TerminalView = lazy(() => import('./TerminalView'));

const dot = (t: Terminal) => {
  const s = stateOf(t).kind;
  return s === 'running' ? (isShell(t) ? 'idle' : 'working') : s === 'failed' ? 'error' : 'ended';
};

export default function TerminalDock() {
  const connected = useCoreState().state === 'connected';
  const panel = useTerminalPanel();
  const all = useTerminals();
  const projects = useProjects();
  const names = useTerminalNames();
  const [renaming, setRenaming] = useState<string | null>(null);
  const tabs = useMemo(() => tabsOf(all, panel), [all, panel]);
  const shown = tabs.find((t) => t.id === panel.shown) ?? tabs.at(-1) ?? null;
  const title = (t: Terminal) => tabTitle(t, names, projects);
  const start = () =>
    void newTerminal(defaultProject(projects, [projectInView(), projectAt(projects, shown?.cwd)?.id]));

  // The last program ended: there is nothing left to show.
  const had = useRef(false);
  useEffect(() => {
    if (!connected) return;
    if (tabs.length > 0) had.current = true;
    else if (had.current) hideTerminals();
  }, [connected, tabs.length]);

  const ended = shown && stateOf(shown);
  return (
    <div className="flex h-full min-h-0 flex-col">
      <header
        data-tauri-drag-region
        className="flex h-9 shrink-0 items-center gap-1 px-2 text-[13px] select-none"
      >
        {tabs.length > 0 && (
          <Tabs value={shown?.id ?? null} onValueChange={(id) => pickTerminal(String(id))} className="min-w-0">
            <TabsList className="max-w-full justify-start overflow-x-auto [scrollbar-width:none]">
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
                    <ContextMenuTrigger className="relative flex shrink-0 items-center">
                      <TabsTrigger
                        value={t.id}
                        data-terminal-tab={t.id}
                        className="max-w-48 pr-7"
                        onDoubleClick={() => setRenaming(t.id)}
                      >
                        <StateDot state={dot(t)} className="size-1.5" />
                        <span className="truncate">{title(t)}</span>
                      </TabsTrigger>
                      <IconButton
                        label={`Close ${title(t)}`}
                        className="absolute right-1 size-5"
                        onClick={() => void closeTerminal(t.id)}
                      >
                        <XIcon className="size-3" />
                      </IconButton>
                    </ContextMenuTrigger>
                    <ContextMenuContent>
                      <ContextMenuItem onClick={() => setRenaming(t.id)}>Rename</ContextMenuItem>
                      <ContextMenuItem onClick={() => void closeTerminal(t.id)}>Close</ContextMenuItem>
                    </ContextMenuContent>
                  </ContextMenu>
                )
              )}
            </TabsList>
          </Tabs>
        )}
        {connected && (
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
                      <ProjectMark id={p.id} className="mx-[3px]" />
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
        <Tooltip>
          <TooltipTrigger render={<IconButton label="Hide terminal" onClick={hideTerminals} />}>
            <PanelRightCloseIcon />
          </TooltipTrigger>
          <TooltipContent>Hide terminal</TooltipContent>
        </Tooltip>
      </header>
      {!connected ? (
        <Empty className="m-auto">Waiting for the core…</Empty>
      ) : !shown ? (
        <Button size="sm" variant="outline" className="m-auto" onClick={start}>
          <PlusIcon /> New terminal
        </Button>
      ) : (
        <>
          <div className="text-muted-foreground shadow-hairline-bottom flex h-7 shrink-0 items-center gap-3 px-3 font-mono text-[11px]">
            <span className="min-w-0 flex-1 truncate">{shown.cwd}</span>
            {ended?.kind === 'done' && <span className="shrink-0">Done</span>}
            {ended?.kind === 'stopped' && <span className="shrink-0">Stopped</span>}
            {ended?.kind === 'failed' && (
              <span className="text-state-failed shrink-0">
                {ended.code === undefined ? 'Failed' : `Exit ${ended.code}`}
              </span>
            )}
          </div>
          <div className="min-h-0 flex-1 px-2 pt-1 pb-1">
            <Suspense fallback={null}>
              <TerminalView
                key={`${shown.id}/${shown.startedAtMs}`}
                terminal={shown.id}
                live={shown.state === 'live'}
              />
            </Suspense>
          </div>
        </>
      )}
    </div>
  );
}
