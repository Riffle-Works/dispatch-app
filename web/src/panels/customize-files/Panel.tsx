// What you can change (defaults/mods/customize-files): every panel, shipped
// or yours, with whether yours replaces a shipped one and why it does not load
// (compiled the way the window loads it), and settings.json with its error.
// "Ask the agent" puts words about it in Customize; "Back to shipped" moves
// your copy aside (undone from Live). The GPUI app's themes, layouts and
// keys.json have no counterpart in this window yet: Look has the appearance.
import { ChevronRightIcon } from 'lucide-react';
import { useMemo, useState } from 'react';

import { Empty } from '@/components/Empty';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { show } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { panel as shippedPanel } from '@/shell/registry';
import { RowCell } from '@/ui/ai/columns';
import { ListRow } from '@/ui/ai/list-row';
import { Pill } from '@/ui/ai/pill';
import { Button } from '@/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';

import { ask, firstLine, moveAside, type PanelInfo, panelList, useArea } from '../customize/area';
import { Dot, Heading, PathLine } from '../customize/bits';

type Filter = 'all' | 'yours' | 'failing';
const FILTERS: [Filter, string][] = [
  ['all', 'All'],
  ['yours', 'Yours'],
  ['failing', 'Not loading'],
];

function stored(): Filter {
  try {
    const v = localStorage.getItem('customize-files.show');
    return v === 'yours' || v === 'failing' ? v : 'all';
  } catch {
    return 'all';
  }
}

export default function CustomizeFiles() {
  const frame = useFrame();
  const files = useArea((a) => a.files);
  const status = useArea((a) => a.status);
  const dir = useArea((a) => a.dir);
  const settingsFile = useArea((a) => a.settingsFile);
  const settingsError = useArea((a) => a.settingsError);
  const [filter, setFilter] = useState<Filter>(stored);
  const [open, setOpen] = useState<string | null>(null);

  const all = useMemo(() => panelList({ files, status }), [files, status]);
  const keep = (p: PanelInfo) =>
    filter === 'yours' ? !!p.path : filter === 'failing' ? p.state === 'failed' : true;
  const list = all.filter(keep);
  const mine = all.filter((p) => p.path).length;
  const failing = all.filter((p) => p.state === 'failed').length;

  const choose = (f: Filter) => {
    setFilter(f);
    try {
      localStorage.setItem('customize-files.show', f);
    } catch {}
  };

  const showSettings = filter === 'all' || (filter === 'failing' && !!settingsError) || filter === 'yours';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="What you can change">
        <div data-tauri-drag-region className="h-full flex-1" />
        <ToggleGroup
          value={[filter]}
          onValueChange={(v) => v[0] && choose(v[0] as Filter)}
          aria-label="Show"
          size="sm"
        >
          {FILTERS.map(([k, words]) => (
            <ToggleGroupItem key={k} value={k} className="px-2 text-[12px]">
              {words}
              {k === 'yours' && mine > 0 && (
                <span className="text-muted-foreground tabular-nums">{mine}</span>
              )}
              {k === 'failing' && failing > 0 && (
                <span className="text-state-failed tabular-nums">{failing}</span>
              )}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        <section className="flex flex-col">
          <Heading
            count={list.length}
            about={<>a file at panels/&lt;name&gt;/panel.tsx wins over the shipped one</>}
          >
            Panels
          </Heading>
          {list.length === 0 && (
            <Empty>{filter === 'failing' ? 'All of them load.' : 'None yet.'}</Empty>
          )}
          {list.map((p) => (
            <PanelRow
              key={p.name}
              p={p}
              open={open === p.name}
              onToggle={() => setOpen(open === p.name ? null : p.name)}
            />
          ))}
          <PathLine className="px-2" path={dir} draft="Add a panel to the app folder that " />
        </section>
        {showSettings && (
          <section className="flex flex-col pt-2">
            <Heading about="laid over the shipped file key by key">Settings</Heading>
            <ListRow
              role="listitem"
              className="h-8 px-2"
              leading={<Dot state={settingsError ? 'failed' : 'yours'} />}
              title="settings.json"
              trailing={
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => show('settings')}
                  disabled={!shippedPanel('settings')}
                >
                  Open Settings
                </Button>
              }
            />
            {settingsError && (
              <p className="text-state-failed px-2 pl-7 text-[12px]">Does not load: {settingsError}</p>
            )}
            <PathLine className="px-2 pl-7" path={settingsFile} />
          </section>
        )}
      </div>
    </div>
  );
}

function PanelRow({ p, open, onToggle }: { p: PanelInfo; open: boolean; onToggle: () => void }) {
  const state = p.state === 'failed' ? 'failed' : p.path ? 'yours' : 'shipped';
  const where = p.path ? `panels/${p.name}/panel.tsx` : `panels/${p.name}`;
  return (
    <div className="flex flex-col">
      <ListRow
        role="listitem"
        className="group/file h-8 px-2"
        leading={<Dot state={state} />}
        title={p.title}
        crumb={<span className="text-muted-foreground font-book font-mono text-[11px]">{p.name}</span>}
        trailing={
          <div className="flex items-center gap-1">
            <div className="hidden items-center gap-0.5 group-hover/file:flex group-focus-within/file:flex">
              <Button size="xs" variant="ghost" onClick={() => ask(`In the ${p.name} panel (${where}), `)}>
                Ask the agent
              </Button>
              {p.path && (
                <Button size="xs" variant="ghost" onClick={() => void moveAside(p.name)}>
                  {p.shipped ? 'Back to shipped' : 'Remove'}
                </Button>
              )}
            </div>
            <RowCell col="state" className="flex w-32 items-center">
              {p.path ? (
                <Pill className={cn('h-5 text-[11px]', p.state === 'failed' && 'text-state-failed')}>
                  {p.state === 'failed' ? 'not loading' : p.shipped ? 'yours, over shipped' : 'yours'}
                </Pill>
              ) : (
                <span className="text-muted-foreground font-book text-[11px]">shipped</span>
              )}
            </RowCell>
          </div>
        }
      />
      {p.error && (
        <button
          type="button"
          onClick={onToggle}
          className="text-state-failed hover:bg-surface-hover rounded-control flex min-h-7 items-start gap-1 px-2 py-1 pl-7 text-left text-[12px]"
        >
          <ChevronRightIcon
            className={cn('mt-0.5 size-3 shrink-0 transition-transform', open && 'rotate-90')}
          />
          {open ? (
            <span className="font-mono text-[11px] whitespace-pre-wrap">{p.error}</span>
          ) : (
            <span className="min-w-0 truncate">Does not load: {firstLine(p.error)}</span>
          )}
        </button>
      )}
    </div>
  );
}
