// The left rail: the pinned panels, projects, a closed More with the rest,
// panel files from the app folder, and one quiet footer row (core status,
// update, appearance, Settings). 28px rows, 8px gutters, resizable 168–320px,
// hidden with ⌘\.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  ArrowUpCircleIcon,
  BlocksIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftIcon,
  Settings2Icon,
  SunIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { inTauri, useCore, useCoreState, useProjects, useTasks } from '@/core/store';
import { cn } from '@/lib/utils';
import { labelColor } from '@/components/colors';
import { useFlag } from '@/shell/layout';
import { show } from '@/shell/nav';
import type { PanelFile } from '@/shell/panel-files';
import { mainPanels, panel, type PanelEntry, SECTIONS } from '@/shell/registry';
import { type Appearance, setAppearance, useAppearance } from '@/shell/theme';
import { IconButton } from '@/ui/ai/icon-button';
import { SidebarNav, type SidebarNavItem } from '@/ui/ai/sidebar-nav';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

type UpdateState = {
  current: string;
  latest: { version: string } | null;
  busy: string | null;
  error: string | null;
};

function useUpdate() {
  const [s, setS] = useState<UpdateState | null>(null);
  useEffect(() => {
    if (!inTauri) return;
    void invoke<UpdateState>('update_state').then(setS);
    const off = listen<UpdateState>('update://state', (e) => setS(e.payload));
    return () => void off.then((f) => f());
  }, []);
  return s;
}

const NEXT: Record<Appearance, Appearance> = { system: 'light', light: 'dark', dark: 'system' };
const APPEARANCE_ICON = { system: MonitorIcon, light: SunIcon, dark: MoonIcon };

function Footer() {
  const core = useCoreState();
  const appearance = useAppearance();
  const update = useUpdate();
  const Icon = APPEARANCE_ICON[appearance];
  const status =
    core.state === 'connected'
      ? `Core ${core.version} · session ${core.session}`
      : core.state === 'down'
        ? `Core down: ${core.error}`
        : core.state === 'missing'
          ? `No core installed. ${core.install}`
          : core.state === 'starting'
            ? 'Starting the core…'
            : 'Looking for the core…';
  return (
    <div className="flex h-9 shrink-0 items-center gap-1 px-2">
      <Tooltip>
        <TooltipTrigger
          render={
            <span className="text-muted-foreground font-book flex min-w-0 flex-1 items-center gap-1.5 pl-1 text-[11px]" />
          }
        >
          <span
            className={cn(
              'size-1.5 shrink-0 rounded-full',
              core.state === 'connected'
                ? 'bg-status-green'
                : core.state === 'down'
                  ? 'bg-red'
                  : 'bg-status-backlog'
            )}
          />
          <span className="truncate">{core.state === 'connected' ? core.session : core.state}</span>
        </TooltipTrigger>
        <TooltipContent>{status}</TooltipContent>
      </Tooltip>
      {update?.latest && (
        <Tooltip>
          <TooltipTrigger
            render={
              <IconButton
                label={`Install Dispatch ${update.latest.version}`}
                className="text-primary"
                disabled={update.busy !== null}
                onClick={() => void invoke('update_install')}
              />
            }
          >
            <ArrowUpCircleIcon />
          </TooltipTrigger>
          <TooltipContent>
            {update.busy ?? `Install Dispatch ${update.latest.version}. Running agents keep running.`}
          </TooltipContent>
        </Tooltip>
      )}
      <Tooltip>
        <TooltipTrigger
          render={
            <IconButton label={`Appearance: ${appearance}`} onClick={() => setAppearance(NEXT[appearance])} />
          }
        >
          <Icon />
        </TooltipTrigger>
        <TooltipContent>Appearance: {appearance}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger render={<IconButton label="Settings (⌘,)" onClick={() => show('settings')} />}>
          <Settings2Icon />
        </TooltipTrigger>
        <TooltipContent>
          Settings <span className="text-tooltip-muted ml-1">⌘,</span>
        </TooltipContent>
      </Tooltip>
    </div>
  );
}

const navPanels = mainPanels.filter((p) => p.nav);

export function Sidebar({
  view,
  onView,
  onProject,
  files,
  onHide,
}: {
  view: string;
  onView: (name: string) => void;
  onProject: (id: string) => void;
  files: PanelFile[];
  onHide: () => void;
}) {
  const projects = useProjects();
  const tasks = useTasks();
  const open = useMemo(() => {
    const n = new Map<string, number>();
    for (const t of tasks) {
      const s = String(t.fields.status ?? '');
      if (!['done', 'landed', 'canceled', 'dropped'].includes(s))
        n.set(t.project, (n.get(t.project) ?? 0) + 1);
    }
    return n;
  }, [tasks]);

  const counts = useCore((st) => navPanels.map((p) => p.count?.(st)).join(','));
  const countOf = useMemo(() => {
    const c = counts.split(',');
    return new Map(navPanels.map((p, i) => [p.name, c[i] ? Number(c[i]) : undefined]));
  }, [counts]);
  const item = (p: PanelEntry): SidebarNavItem => {
    const n = countOf.get(p.name);
    return {
      id: p.name,
      label: p.title,
      icon: <p.icon />,
      count: n || undefined,
      state: p.attention && n ? 'attention' : 'default',
    };
  };
  const sections = [...new Set(navPanels.map((p) => p.nav!.section))]
    .filter((sec) => sec !== 'main')
    .sort((a, b) => (SECTIONS[a]?.order ?? 50) - (SECTIONS[b]?.order ?? 50) || a.localeCompare(b));
  const extra = files.filter((f) => !panel(f.name));
  const [moreOpen, setMoreOpen] = useFlag('frame.sidebar.more');
  const pinned = navPanels.filter((p) => p.nav!.section === 'main');
  // While More is closed, a panel in it still shows when it waits on you or is open.
  const surfaced = moreOpen
    ? []
    : navPanels.filter(
        (p) => p.nav!.section === 'more' && (p.name === view || (p.attention && countOf.get(p.name)))
      );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div data-tauri-drag-region className="flex h-9 shrink-0 items-center justify-end px-2">
        <IconButton label="Hide the sidebar (⌘\)" data-bench="toggle-sidebar" onClick={onHide}>
          <PanelLeftIcon />
        </IconButton>
      </div>
      <SidebarNav
        className="min-h-0 flex-1 px-2 pt-0"
        activeId={view}
        onSelect={(id) => (id.startsWith('project:') ? onProject(id.slice(8)) : onView(id))}
        sections={[
          { id: 'main', items: [...pinned, ...surfaced].map(item) },
          ...(projects.length > 0
            ? [
                {
                  id: 'projects',
                  label: 'Projects',
                  items: projects.map((p) => ({
                    id: `project:${p.id}`,
                    label: p.name ?? p.id,
                    icon: (
                      <span
                        className="mx-[3px] block size-2 rounded-[3px]"
                        style={{ background: labelColor(p.name ?? p.id) }}
                      />
                    ),
                    count: open.get(p.id) || undefined,
                  })),
                },
              ]
            : []),
          ...sections.map((sec) => ({
            id: `section:${sec}`,
            label: SECTIONS[sec]?.label ?? sec[0].toUpperCase() + sec.slice(1),
            items: navPanels.filter((p) => p.nav!.section === sec).map(item),
            ...(sec === 'more'
              ? { collapsible: true, collapsed: !moreOpen, onToggle: () => setMoreOpen((o) => !o) }
              : {}),
          })),
          ...(extra.length > 0
            ? [
                {
                  id: 'files',
                  label: 'Your panels',
                  items: extra.map((f) => ({
                    id: `file:${f.name}`,
                    label: f.name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()),
                    icon: <BlocksIcon />,
                  })),
                },
              ]
            : []),
        ]}
      />
      <Footer />
    </div>
  );
}
