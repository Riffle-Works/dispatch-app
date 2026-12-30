// The left rail: the panels with a `Slot` (Coming in and what waits under it),
// the pinned panels (right-click any row to pin, unpin or move it), projects, a closed More with the rest, panel files from the app
// folder, a quiet "Mac busy" row while the core holds new runs for room, and
// one quiet footer row (core status, update, appearance, Settings). 28px rows, 8px gutters, resizable 176–320px,
// hidden with ⌘\.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  ArrowDownIcon,
  ArrowUpCircleIcon,
  ArrowUpIcon,
  BlocksIcon,
  GaugeIcon,
  MonitorIcon,
  MoonIcon,
  PanelLeftIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  Settings2Icon,
  SunIcon,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { inTauri, useCore, useCoreState, useMachine, useProjects, useTasks } from '@/core/store';
import { busyNote } from '@/lib/machine';
import { coreWords, machineOf } from '@/lib/place';
import { cn } from '@/lib/utils';
import { labelColor } from '@/components/colors';
import { addAndOpen } from '@/shell/add-project';
import { useFlag } from '@/shell/layout';
import { show } from '@/shell/nav';
import { NavArrows } from '@/shell/NavArrows';
import type { PanelFile } from '@/shell/panel-files';
import { movePin, pin, unpin, usePins } from '@/shell/pins';
import { mainPanels, panel, type PanelEntry, slotted } from '@/shell/registry';
import { type Appearance, setAppearance, useAppearance } from '@/shell/theme';
import { IconButton } from '@/ui/ai/icon-button';
import { SidebarNav, type SidebarNavItem } from '@/ui/ai/sidebar-nav';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/ui/context-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover';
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

/** While the Mac is busy: how many runs wait, and (hover or click) why. */
function MachineBusy() {
  const note = busyNote(useMachine(), machineOf(useCoreState()));
  if (!note) return null;
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        className="text-muted-foreground hover:text-foreground font-book mx-2 flex h-7 shrink-0 items-center gap-1.5 rounded-md px-1 text-left text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <GaugeIcon className="text-state-waiting size-3.5 shrink-0" />
        <span className="truncate">{note.label}</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="w-auto max-w-64 px-2.5 py-1.5 text-[12px]">
        {note.why}
      </PopoverContent>
    </Popover>
  );
}

const NEXT: Record<Appearance, Appearance> = { system: 'light', light: 'dark', dark: 'system' };
const APPEARANCE_ICON = { system: MonitorIcon, light: SunIcon, dark: MoonIcon };

function Footer() {
  const core = useCoreState();
  const appearance = useAppearance();
  const update = useUpdate();
  const Icon = APPEARANCE_ICON[appearance];
  const words = coreWords(core);
  const status =
    words?.about ??
    (core.state === 'missing'
      ? `No core installed. ${core.install}`
      : core.state === 'starting'
        ? 'Starting the core…'
        : 'Looking for the core…');
  return (
    <div className="flex h-9 shrink-0 items-center gap-1 px-2">
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              onClick={() => show('settings', { section: 'place' })}
              className="text-muted-foreground hover:text-foreground font-book flex min-w-0 flex-1 items-center gap-1.5 rounded-md pl-1 text-left text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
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
          <span className="truncate">
            {words?.label ?? (core.state === 'missing' ? 'No core' : 'Starting…')}
          </span>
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
// Panels with a sidebar count, wherever they sit (a pinned panel may have no `nav`).
const counted = mainPanels.filter((p) => p.count);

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

  const counts = useCore((st) => counted.map((p) => p.count?.(st)).join(','));
  const countOf = useMemo(() => {
    const c = counts.split(',');
    return new Map(counted.map((p, i) => [p.name, c[i] ? Number(c[i]) : undefined]));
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
  const extra = files.filter((f) => !panel(f.name));
  const [moreOpen, setMoreOpen] = useFlag('frame.sidebar.more');
  const pins = usePins();
  const pinned = pins.map((n) => panel(n)).filter((p): p is PanelEntry => p !== undefined);
  // More: every sidebar panel not pinned, in its meta's order.
  const more = navPanels.filter((p) => !pins.includes(p.name));
  // While More is closed, a panel in it still shows when it waits on you or is open.
  const surfaced = moreOpen
    ? []
    : more.filter((p) => p.name === view || (p.attention && countOf.get(p.name)));
  // The row right-clicked, for the pin menu.
  const [target, setTarget] = useState<string | null>(null);
  const targetPanel = target ? panel(target) : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div data-tauri-drag-region className="flex h-9 shrink-0 items-center justify-end px-2">
        <IconButton label="Hide the sidebar (⌘\)" data-bench="toggle-sidebar" onClick={onHide}>
          <PanelLeftIcon />
        </IconButton>
        <NavArrows />
      </div>
      <ContextMenu>
        <ContextMenuTrigger
          className="flex min-h-0 flex-1 flex-col"
          onContextMenu={(e) => {
            const id = (e.target as HTMLElement).closest('[data-nav-item]')?.getAttribute('data-nav-item');
            setTarget(id && panel(id) ? id : null);
          }}
        >
      <SidebarNav
        className="min-h-0 flex-1 px-2 pt-0"
        activeId={view}
        onSelect={(id) => {
          if (id === 'add-project') void addAndOpen();
          else if (id.startsWith('project:')) onProject(id.slice(8));
          else onView(id);
        }}
        sections={[
          ...slotted.map((p) => ({
            id: `slot:${p.name}`,
            items: [],
            content: p.Slot && <p.Slot active={view === p.name} />,
          })),
          { id: 'main', items: [...pinned, ...surfaced].map(item) },
          {
            id: 'projects',
            label: 'Projects',
            action: (
              <Tooltip>
                <TooltipTrigger
                  render={<IconButton label="Add a project" className="-mr-1.5" onClick={() => void addAndOpen()} />}
                >
                  <PlusIcon />
                </TooltipTrigger>
                <TooltipContent>Add a project</TooltipContent>
              </Tooltip>
            ),
            items:
              projects.length === 0
                ? [{ id: 'add-project', label: 'Add a project', icon: <PlusIcon /> }]
                : projects.map((p) => ({
                    id: `project:${p.id}`,
                    label: p.name || 'Unnamed project',
                    icon: (
                      <span
                        className="mx-[3px] block size-2 rounded-[3px]"
                        style={{ background: labelColor(p.name ?? p.id) }}
                      />
                    ),
                    count: open.get(p.id) || undefined,
                  })),
          },
          ...(more.length > 0
            ? [
                {
                  id: 'section:more',
                  label: 'More',
                  items: more.map(item),
                  collapsible: true,
                  collapsed: !moreOpen,
                  onToggle: () => setMoreOpen((o) => !o),
                },
              ]
            : []),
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
        </ContextMenuTrigger>
        <ContextMenuContent>
          {targetPanel &&
            (pins.includes(targetPanel.name) ? (
              <>
                <ContextMenuItem onClick={() => movePin(targetPanel.name, -1)}>
                  <ArrowUpIcon /> Move up
                </ContextMenuItem>
                <ContextMenuItem onClick={() => movePin(targetPanel.name, 1)}>
                  <ArrowDownIcon /> Move down
                </ContextMenuItem>
                <ContextMenuItem onClick={() => unpin(targetPanel.name)}>
                  <PinOffIcon /> Unpin {targetPanel.title}
                </ContextMenuItem>
              </>
            ) : (
              <ContextMenuItem onClick={() => pin(targetPanel.name)}>
                <PinIcon /> Pin {targetPanel.title}
              </ContextMenuItem>
            ))}
          {targetPanel && <ContextMenuSeparator />}
          <ContextMenuItem onClick={() => show('settings', { section: 'sidebar' })}>
            <Settings2Icon /> Edit the sidebar…
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <MachineBusy />
      <Footer />
    </div>
  );
}
