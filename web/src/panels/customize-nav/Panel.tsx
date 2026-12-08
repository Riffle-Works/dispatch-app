// Customize (defaults/mods/customize-nav): the front of the area for changing
// the app itself. In the GPUI app it was the area's own rail; here the
// sidebar's Customize section is the rail, and this page says where you are:
// a row per part with what needs a look counted, the app folder (every panel
// is a file in it your agent edits), and the latest changes.
import { ActivityIcon, FolderIcon, PaletteIcon, SparklesIcon } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useMemo } from 'react';

import { PanelHeader } from '@/shell/layout';
import { show } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { ListRow } from '@/ui/ai/list-row';

import { panelList, useArea } from '../customize/area';
import { ago, Dot, Heading, PathLine } from '../customize/bits';

const PARTS: { name: string; title: string; about: string; icon: LucideIcon }[] = [
  {
    name: 'customize',
    title: 'Change with an agent',
    about: 'Say what to change; Claude or Codex edits the files',
    icon: SparklesIcon,
  },
  {
    name: 'customize-files',
    title: 'What you can change',
    about: 'Every panel and settings file, yours and shipped',
    icon: FolderIcon,
  },
  { name: 'customize-look', title: 'Look', about: 'Light, dark or the system’s', icon: PaletteIcon },
  {
    name: 'customize-live',
    title: 'Live',
    about: 'What changed while the window is open, with undo',
    icon: ActivityIcon,
  },
];

export default function CustomizeNav() {
  const frame = useFrame();
  const home = useArea((a) => a.home);
  const files = useArea((a) => a.files);
  const status = useArea((a) => a.status);
  const changes = useArea((a) => a.changes);
  const settingsError = useArea((a) => a.settingsError);
  const all = useMemo(() => panelList({ files, status }), [files, status]);
  const broken = all.filter((p) => p.state === 'failed').length + (settingsError ? 1 : 0);
  const mine = all.filter((p) => p.path).length;
  const failing = changes.filter((c) => !c.undone && c.state === 'failed').length;

  const counts: Record<string, { n: number; bad?: boolean } | undefined> = {
    'customize-files': broken ? { n: broken, bad: true } : mine ? { n: mine } : undefined,
    'customize-live': failing
      ? { n: failing, bad: true }
      : changes.length
        ? { n: changes.length }
        : undefined,
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Customize" />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[720px] flex-col px-4 pt-6 pb-6">
          <div className="flex flex-col gap-1 px-2 pb-3">
            <h2 className="text-[15px] font-semibold">Changing the app itself</h2>
            <p className="text-muted-foreground font-book text-[13px] leading-[1.5]">
              Every panel of this window is a file your agent can edit. Your copy of one wins over the shipped
              panel of its name; move it away and the shipped one is back.
            </p>
          </div>
          <div role="list" className="flex flex-col">
            {PARTS.map((p) => {
              const c = counts[p.name];
              return (
                <ListRow
                  key={p.name}
                  role="button"
                  className="h-8 px-2"
                  leading={<p.icon className="text-muted-foreground size-3.5" />}
                  title={p.title}
                  crumb={
                    <span className="text-muted-foreground font-book truncate text-[12px] font-normal">
                      {p.about}
                    </span>
                  }
                  trailing={
                    c && (
                      <span
                        className={
                          c.bad
                            ? 'text-state-failed text-[12px] tabular-nums'
                            : 'text-muted-foreground font-book text-[12px] tabular-nums'
                        }
                      >
                        {c.n}
                        {c.bad ? ' not loading' : ''}
                      </span>
                    )
                  }
                  onClick={() => show(p.name)}
                />
              );
            })}
          </div>
          <div className="pt-4">
            <Heading about="panels/<name>/panel.tsx">The app folder</Heading>
            <PathLine className="px-2" path={home} draft="Add a panel to the app folder that " />
          </div>
          {changes.length > 0 && (
            <div className="pt-2">
              <Heading count={changes.length}>Latest changes</Heading>
              {changes.slice(0, 3).map((c) => (
                <ListRow
                  key={c.n}
                  role="button"
                  className="h-8 px-2"
                  leading={<Dot state={c.undone ? 'undone' : c.state} />}
                  title={
                    <span className="font-normal">
                      {c.kind === 'settings' ? `Settings: ${c.name}` : `The ${c.name} panel`}
                    </span>
                  }
                  trailing={
                    <span className="text-muted-foreground font-book text-[11px]">{ago(c.atMs)}</span>
                  }
                  onClick={() => show('customize-live')}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
