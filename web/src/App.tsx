// The frame: a sidebar on the window's own surface, and the view in a rounded
// panel inset into it (the old desktop app's TwoViewShell look). The top strip
// of both is the window's drag region; the traffic lights sit over the sidebar.
import { invoke } from '@tauri-apps/api/core';
import {
  BellIcon,
  BlocksIcon,
  KanbanSquareIcon,
  MonitorIcon,
  MoonIcon,
  SparklesIcon,
  SunIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';

import { inTauri, useCoreState, useOverseer, useTasks } from '@/core/store';
import { runScrollBench } from '@/lib/bench';
import { setTheme, type ThemeChoice, useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { ModPanel, useModList } from '@/mods/runtime';
import { SidebarNav } from '@/ui/ai/sidebar-nav';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';
import { Board } from '@/views/Board';
import { Overseer } from '@/views/Overseer';

function initialView() {
  const v = new URLSearchParams(location.search).get('view');
  if (v) return v;
  try {
    return localStorage.getItem('frame.view') ?? 'overseer';
  } catch {
    return 'overseer';
  }
}

function CoreDot() {
  const core = useCoreState();
  const label =
    core.state === 'connected'
      ? `Core ${core.version} · ${core.session}`
      : core.state === 'down'
        ? `Core down: ${core.error}`
        : core.state === 'missing'
          ? 'No core installed'
          : core.state === 'starting'
            ? 'Starting the core…'
            : 'Looking for the core…';
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="text-muted-foreground font-book flex min-w-0 items-center gap-1.5 text-[11px]" />
        }
      >
        <span
          className={cn(
            'size-1.5 shrink-0 rounded-full',
            core.state === 'connected' ? 'bg-status-green' : core.state === 'down' ? 'bg-red' : 'bg-status-backlog'
          )}
        />
        <span className="truncate">{core.state === 'connected' ? core.session : core.state}</span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function ThemeSwitch() {
  const theme = useTheme();
  return (
    <ToggleGroup
      value={[theme]}
      onValueChange={(v) => v[0] && setTheme(v[0] as ThemeChoice)}
      size="sm"
      aria-label="Theme"
    >
      <ToggleGroupItem value="system" aria-label="Follow the system">
        <MonitorIcon />
      </ToggleGroupItem>
      <ToggleGroupItem value="light" aria-label="Light">
        <SunIcon />
      </ToggleGroupItem>
      <ToggleGroupItem value="dark" aria-label="Dark">
        <MoonIcon />
      </ToggleGroupItem>
    </ToggleGroup>
  );
}

export function App() {
  const [view, setView] = useState(initialView);
  const overseer = useOverseer();
  const tasks = useTasks();
  const core = useCoreState();
  const mods = useModList();

  const select = (id: string) => {
    setView(id);
    try {
      localStorage.setItem('frame.view', id);
    } catch {}
  };

  // Start-up numbers: the first frame, and the first frame with the core's data.
  useEffect(() => {
    if (!inTauri) return;
    requestAnimationFrame(() => void invoke('ready', { what: 'first frame' }));
    void invoke<{ bench: string | null; view: string | null; theme: string | null; board: string | null }>('launch_options').then((o) => {
      if (o.board) {
        const [project, mode] = o.board.split(':');
        try {
          localStorage.setItem('board.project', project);
          if (mode) localStorage.setItem('board.mode', mode);
        } catch {}
      }
      if (o.view) setView(o.view);
      if (o.theme === 'light' || o.theme === 'dark') setTheme(o.theme);
      const m = o.bench;
      if (m?.startsWith('scroll-')) {
        try {
          localStorage.setItem('board.mode', m === 'scroll-columns' ? 'columns' : 'list');
          localStorage.setItem('board.words', '');
          localStorage.setItem('board.priority', 'any');
          localStorage.setItem('board.project', 'perf');
        } catch {}
        setView('board');
        void runScrollBench(m);
      }
    });
  }, []);
  const [painted, setPainted] = useState(false);
  useEffect(() => {
    if (painted || !inTauri || core.state !== 'connected' || tasks.length === 0) return;
    setPainted(true);
    requestAnimationFrame(() => void invoke('ready', { what: 'first frame with the core data' }));
  }, [painted, core.state, tasks.length]);

  const review = tasks.filter((t) => t.fields.status === 'review').length;
  const mod = mods.find((m) => `mod:${m.name}` === view);

  return (
    <div className="bg-frame flex h-full">
      <aside className="flex w-56 shrink-0 flex-col">
        <div data-tauri-drag-region className="h-11 shrink-0" />
        <SidebarNav
          className="min-h-0 flex-1"
          activeId={view}
          onSelect={select}
          sections={[
            {
              id: 'main',
              items: [
                {
                  id: 'overseer',
                  label: 'Overseer',
                  icon: <SparklesIcon />,
                  count: overseer.items.length || undefined,
                  state: overseer.items.length > 0 ? 'attention' : 'default',
                },
                { id: 'board', label: 'Board', icon: <KanbanSquareIcon />, count: review ? `${review} in review` : undefined },
                              ],
            },
            {
              id: 'mods',
              label: 'Mods',
              items: mods.map((m) => ({
                id: `mod:${m.name}`,
                label: m.name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()),
                icon: <BlocksIcon />,
              })),
            },
          ]}
        />
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <CoreDot />
          <ThemeSwitch />
        </div>
      </aside>
      <main className="bg-background border-border-panel shadow-panel rounded-popover relative my-2 mr-2 min-h-0 min-w-0 flex-1 overflow-hidden border-[0.5px]">
        <div data-tauri-drag-region className="absolute inset-x-0 top-0 z-10 h-2" />
        {view === 'board' ? <Board /> : mod ? <ModPanel key={mod.name} mod={mod} /> : <Overseer />}
      </main>
    </div>
  );
}
