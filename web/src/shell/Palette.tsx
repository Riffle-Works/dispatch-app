// ⌘K: jump to any panel (the sidebar shows only a few), a project's board or a
// task, or switch the appearance.
// What GPUI's topbar search did, as Linear's command menu. Loaded on first use.
import {
  ArrowRightLeftIcon,
  ArrowUpRightIcon,
  DownloadIcon,
  MonitorIcon,
  MoonIcon,
  PinIcon,
  PinOffIcon,
  PlayIcon,
  PlusIcon,
  SquareTerminalIcon,
  SunIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { useEffect, useMemo, useState } from 'react';

import { openRunFile } from '@/components/MoveRun';
import { ProjectMark } from '@/components/project-color';
import { StatusGlyph } from '@/components/task-glyphs';
import { type Task, useList, useProjects, useRuns, useTasks } from '@/core/store';
import { groupScripts, scriptId } from '@/panels/scripts/model';
import { ScriptItem } from '@/panels/scripts/PaletteItem';
import { type Script, useScriptPins, useScripts } from '@/panels/scripts/run';
import type { Terminal } from '@/panels/sessions/model';
import { defaultProject } from '@/panels/terminal/model';
import { newTerminal, toggleTerminals, useTerminalPanel } from '@/panels/terminal/open';
import { projectInView, show, usePanelArgs, useView } from '@/shell/nav';
import { NEW_TASK_KEY, openNewTask } from '@/shell/new-task';
import { pin, unpin, usePins } from '@/shell/pins';
import { mainPanels, panel, type PanelEntry, pinnable } from '@/shell/registry';
import { useTaskModal } from '@/shell/task-modal';
import { setAppearance } from '@/shell/theme';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from '@/ui/command';
import { Dialog, DialogContent, DialogTitle } from '@/ui/dialog';
import { dispatchOrOpen } from '@/views/issue/DispatchButton';
import { addAndOpen } from '@/shell/add-project';
import { openImport } from '@/shell/import-chats';
import { failureText, runAction, runActionLabel } from '@/views/issue/run-action';

/** The task on screen: the task modal's, else the task page's (its last one when opened bare). */
function useCurrentTask(tasks: Task[]): Task | null {
  const modal = useTaskModal();
  const view = useView();
  const args = usePanelArgs<{ project?: string; id?: string }>('task');
  let at: { project?: string; id?: string } | null = modal;
  if (!at && view === 'task') {
    at = args;
    if (!at.id) {
      try {
        at = JSON.parse(localStorage.getItem('task.last') ?? '{}') as { project?: string; id?: string };
      } catch {
        at = null;
      }
    }
  }
  if (!at?.id) return null;
  return tasks.find((t) => t.id === at.id && (!at.project || t.project === at.project)) ?? null;
}

export default function Palette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const projects = useProjects();
  const tasks = useTasks();
  const pins = usePins();
  const runs = useRuns();
  const current = useCurrentTask(tasks);
  const action = current ? runAction(runs, current) : null;
  // Pin commands show once something is typed ("pin docs"), not on an empty menu.
  const [q, setQ] = useState('');
  useEffect(() => {
    if (open) setQ('');
  }, [open]);
  // Every page: the pinned ones first, then the rest by name.
  const pinned = pins.map((n) => panel(n)).filter((p): p is PanelEntry => p !== undefined);
  const pages = [
    ...pinned,
    ...mainPanels.filter((p) => !pins.includes(p.name)).sort((a, b) => a.title.localeCompare(b.title)),
  ];
  const names = useMemo(() => new Map(projects.map((p) => [p.id, p.name || 'Unnamed project'])), [projects]);
  // A new terminal starts in the project in view: the open task's, else the one last shown.
  const here = defaultProject(projects, [current?.project, projectInView()]);
  // The project in view's scripts: pinned ones always, the rest once something is typed.
  const terminals = useList<Terminal>('terminals');
  const { open: terminalOpen } = useTerminalPanel();
  const scriptPins = useScriptPins();
  const scriptsOf = here?.path ? here : projects.find((p) => p.path);
  const read = useScripts(open ? scriptsOf?.id : null);
  const scripts = useMemo(() => {
    if (!read || !('scripts' in read)) return [];
    const [first] = groupScripts(read.scripts, scriptPins);
    const pinned: Script[] = first?.id === 'pinned' ? first.items : [];
    if (q.trim() === '') return pinned;
    const ids = new Set(pinned.map(scriptId));
    return [...pinned, ...read.scripts.filter((s) => !ids.has(scriptId(s)))];
  }, [read, scriptPins, q]);
  const go = (f: () => void) => {
    onOpenChange(false);
    f();
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        className="top-[18%] translate-y-0 overflow-hidden sm:max-w-[560px]"
      >
        <DialogTitle className="sr-only">Go to</DialogTitle>
        <Command loop>
          <CommandInput placeholder="Go to a panel, project or task…" value={q} onValueChange={setQ} />
          <CommandList className="max-h-[360px]">
            <CommandEmpty>Nothing matches.</CommandEmpty>
            {current && action && action.kind !== 'none' && (
              <CommandGroup heading="Task">
                <CommandItem
                  value={`${runActionLabel(action)} dispatch run ${String(current.fields.title ?? '')}`}
                  onSelect={() => go(() => void dispatchOrOpen(current).catch((e: unknown) => toast.error(failureText(e))))}
                >
                  {action.kind === 'open' ? <ArrowUpRightIcon /> : <PlayIcon />}
                  <span className="truncate">
                    {runActionLabel(action)} {String(current.fields.title ?? '') || current.key || 'task'}
                  </span>
                </CommandItem>
              </CommandGroup>
            )}
            <CommandGroup heading="Go to">
              {pages.map((p) => {
                const i = pins.indexOf(p.name);
                return (
                  <CommandItem
                    key={p.name}
                    value={`panel ${p.title}`}
                    onSelect={() => go(() => show(p.name))}
                  >
                    <p.icon /> {p.title}
                    {i >= 0 && i < 9 && <CommandShortcut>⌘{i + 1}</CommandShortcut>}
                    {p.name === 'settings' && <CommandShortcut>⌘,</CommandShortcut>}
                  </CommandItem>
                );
              })}
            </CommandGroup>
            {q.trim() !== '' && (
            <CommandGroup heading="Sidebar">
              {pages.filter((p) => pinnable.includes(p)).map((p) =>
                pins.includes(p.name) ? (
                  <CommandItem key={p.name} value={`unpin ${p.title}`} onSelect={() => go(() => unpin(p.name))}>
                    <PinOffIcon /> Unpin {p.title}
                  </CommandItem>
                ) : (
                  <CommandItem key={p.name} value={`pin ${p.title}`} onSelect={() => go(() => pin(p.name))}>
                    <PinIcon /> Pin {p.title} to the sidebar
                  </CommandItem>
                )
              )}
            </CommandGroup>
            )}
            <CommandGroup heading="Create">
              <CommandItem value="new task create issue" onSelect={() => go(() => openNewTask(here?.id))}>
                <PlusIcon /> New task…
                <CommandShortcut>{NEW_TASK_KEY}</CommandShortcut>
              </CommandItem>
              <CommandItem value="import claude sessions chats" onSelect={() => go(openImport)}>
                <DownloadIcon /> Import Claude sessions…
              </CommandItem>
            </CommandGroup>
            <CommandGroup heading="Terminal">
              <CommandItem value="show hide toggle terminal panel" onSelect={() => go(toggleTerminals)}>
                <SquareTerminalIcon /> {terminalOpen ? 'Hide terminal' : 'Show terminal'}
              </CommandItem>
              <CommandItem value="new terminal shell" onSelect={() => go(() => void newTerminal(here))}>
                <SquareTerminalIcon /> New terminal
                {here && <CommandShortcut className="font-book">{here.name || 'Unnamed project'}</CommandShortcut>}
              </CommandItem>
              {q.trim() !== '' &&
                projects
                  .filter((p) => p.path && p !== here)
                  .map((p) => (
                    <CommandItem
                      key={p.id}
                      value={`new terminal shell in ${p.name || 'Unnamed project'}`}
                      onSelect={() => go(() => void newTerminal(p))}
                    >
                      <SquareTerminalIcon /> New terminal in {p.name || 'Unnamed project'}
                    </CommandItem>
                  ))}
            </CommandGroup>
            {scripts.length > 0 && (
              <CommandGroup heading={`${scriptsOf?.name || 'Unnamed project'} scripts`}>
                {scripts.map((sc) => (
                  <ScriptItem
                    key={scriptId(sc)}
                    s={sc}
                    project={scriptsOf?.id ?? ''}
                    pins={scriptPins}
                    terminals={terminals}
                    go={go}
                  />
                ))}
              </CommandGroup>
            )}
            <CommandGroup heading="Projects">
              {projects.map((p) => (
                <CommandItem
                  key={p.id}
                  value={`project ${p.name || 'Unnamed project'}`}
                  onSelect={() => go(() => show('issues', { project: p.id }))}
                >
                  <ProjectMark id={p.id} className="mx-[3px]" />
                  {p.name || 'Unnamed project'}
                </CommandItem>
              ))}
              <CommandItem value="open a run file moved import" onSelect={() => go(() => void openRunFile())}>
                <ArrowRightLeftIcon /> Open a run file…
              </CommandItem>
              <CommandItem value="add a project new folder" onSelect={() => go(() => void addAndOpen())}>
                <PlusIcon /> Add a project…
              </CommandItem>
            </CommandGroup>
            <CommandGroup heading="Tasks">
              {tasks.slice(0, 2000).map((t) => (
                <CommandItem
                  key={`${t.project}/${t.id}`}
                  value={`${t.id} ${String(t.fields.title ?? '')}`}
                  onSelect={() => go(() => show('board', { project: t.project, task: t.id }))}
                >
                  <StatusGlyph status={String(t.fields.status ?? 'backlog')} />
                  <span className="truncate">{String(t.fields.title ?? t.key ?? 'Untitled')}</span>
                  <CommandShortcut className="font-book">{names.get(t.project)}</CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
            <CommandGroup heading="Appearance">
              <CommandItem value="appearance system" onSelect={() => go(() => setAppearance('system'))}>
                <MonitorIcon /> Follow the system
              </CommandItem>
              <CommandItem value="appearance light" onSelect={() => go(() => setAppearance('light'))}>
                <SunIcon /> Light
              </CommandItem>
              <CommandItem value="appearance dark" onSelect={() => go(() => setAppearance('dark'))}>
                <MoonIcon /> Dark
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
