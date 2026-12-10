// ⌘K: jump to any panel (the sidebar shows only a few), a project's board or a
// task, or switch the appearance.
// What GPUI's topbar search did, as Linear's command menu. Loaded on first use.
import { MonitorIcon, MoonIcon, PinIcon, PinOffIcon, SunIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

import { labelColor } from '@/components/colors';
import { StatusGlyph } from '@/components/task-glyphs';
import { useProjects, useTasks } from '@/core/store';
import { show } from '@/shell/nav';
import { pin, unpin, usePins } from '@/shell/pins';
import { mainPanels, panel, type PanelEntry, pinnable } from '@/shell/registry';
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
  const names = useMemo(() => new Map(projects.map((p) => [p.id, p.name ?? p.id])), [projects]);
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
            {projects.length > 0 && (
              <CommandGroup heading="Projects">
                {projects.map((p) => (
                  <CommandItem
                    key={p.id}
                    value={`project ${p.name ?? p.id}`}
                    onSelect={() => go(() => show('board', { project: p.id }))}
                  >
                    <span
                      className="mx-[3px] size-2 rounded-[3px]"
                      style={{ background: labelColor(p.name ?? p.id) }}
                    />
                    {p.name ?? p.id}
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            <CommandGroup heading="Tasks">
              {tasks.slice(0, 2000).map((t) => (
                <CommandItem
                  key={`${t.project}/${t.id}`}
                  value={`${t.id} ${String(t.fields.title ?? '')}`}
                  onSelect={() => go(() => show('board', { project: t.project, task: t.id }))}
                >
                  <StatusGlyph status={String(t.fields.status ?? 'backlog')} />
                  <span className="truncate">{String(t.fields.title ?? t.id)}</span>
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
