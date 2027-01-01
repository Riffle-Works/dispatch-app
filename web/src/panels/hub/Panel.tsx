// The Hub: panels, themes and layouts other people made, as dispatch.foo
// lists them after review (defaults/mods/hub). Preview downloads a mod at the
// exact commit it is pinned to and shows every file's code; only then does
// Install put it in the app folder. A panel is a folder holding `panel.tsx`
// and installs as a panel file (`panels/<id>/`, see shell/file-panels.tsx),
// so it joins the sidebar under Your panels at once. This window has no
// themes or layouts, so it only shows those. The host does the network and
// the files (`hub_list`, `hub_preview`, `hub_install`, `hub_remove`, from
// crates/app-core/src/hub.rs).
import { invoke } from '@tauri-apps/api/core';
import { ArrowLeftIcon, RefreshCwIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { Empty } from '@/components/Empty';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { show } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { Columns, ColumnsRow } from '@/ui/ai/columns';
import { IconButton } from '@/ui/ai/icon-button';
import { Button } from '@/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';

type Kind = 'panel' | 'theme' | 'layout';
export type Entry = {
  id: string;
  name: string;
  kind: Kind;
  summary: string;
  author: string;
  repo: string;
  commit: string;
  path: string;
  added?: string;
  /** The commit installed here, if the hub installed it. */
  installed?: string | null;
};
type File = { path: string; size: number; text?: string | null };
type Preview = { entry: Entry; place: string; files: File[] };

const KINDS: [Kind | 'all', string][] = [
  ['all', 'All'],
  ['panel', 'Panels'],
  ['theme', 'Themes'],
  ['layout', 'Layouts'],
];

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

function savedKind(): Kind | 'all' {
  try {
    const v = localStorage.getItem('hub.kind');
    return v === 'panel' || v === 'theme' || v === 'layout' ? v : 'all';
  } catch {
    return 'all';
  }
}

export default function Hub() {
  const frame = useFrame();
  const [list, setList] = useState<Entry[] | null>(null);
  const [kind, setKind] = useState(savedKind);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);

  // One host step: shown while it runs, its refusal kept on screen.
  const step = useCallback(async <T,>(words: string, f: () => Promise<T>): Promise<T | undefined> => {
    setBusy(words);
    setNote(null);
    try {
      return await f();
    } catch (e) {
      setNote({ text: said(e), tone: 'error' });
      return undefined;
    } finally {
      setBusy(null);
    }
  }, []);

  const refresh = useCallback(async () => {
    const l = await step('Reading the hub', () => invoke<Entry[]>('hub_list'));
    if (l) setList(l);
  }, [step]);

  // The list isn't in the snapshot: read once, then on Refresh.
  useEffect(() => {
    if (list === null) void refresh();
  }, [list, refresh]);

  const open = async (e: Entry) => {
    const p = await step(`Downloading ${e.name}`, () => invoke<Preview>('hub_preview', { id: e.id }));
    if (p) setPreview(p);
  };
  const install = async (e: Entry) => {
    const place = await step(`Installing ${e.name}`, () =>
      invoke<string>('hub_install', { id: e.id, commit: e.commit })
    );
    if (place === undefined) return;
    setPreview(null);
    await refresh();
    setNote({ text: `${e.name} is in the sidebar`, tone: 'ok' });
  };
  const remove = async (e: Entry) => {
    const gone = await step(`Removing ${e.name}`, () => invoke<string>('hub_remove', { id: e.id }));
    if (gone === undefined) return;
    await refresh();
    setNote({ text: `${e.name} is removed`, tone: 'ok' });
  };

  const shown = useMemo(() => (list ?? []).filter((e) => kind === 'all' || e.kind === kind), [list, kind]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title={preview ? undefined : 'Hub'}>
        {preview ? (
          <>
            <IconButton label="Back to the hub" onClick={() => setPreview(null)}>
              <ArrowLeftIcon />
            </IconButton>
            <div className="min-w-0 truncate font-medium">{preview.entry.name}</div>
          </>
        ) : (
          <ToggleGroup
            value={[kind]}
            onValueChange={(v) => {
              const k = (v[0] ?? 'all') as Kind | 'all';
              setKind(k);
              try {
                localStorage.setItem('hub.kind', k);
              } catch {}
            }}
            aria-label="Kind"
            className="ml-2"
          >
            {KINDS.map(([k, words]) => (
              <ToggleGroupItem key={k} value={k} className="px-2.5 text-[12px]">
                {words}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        <div className="flex-1" />
        {(busy || note) && (
          <span
            role="status"
            className={cn(
              'font-book min-w-0 truncate text-[11px]',
              busy ? 'text-muted-foreground' : note?.tone === 'error' ? 'text-red' : 'text-green'
            )}
          >
            {busy ? `${busy}…` : note?.text}
          </span>
        )}
        {!preview && (
          <IconButton label="Refresh" disabled={!!busy} onClick={() => void refresh()}>
            <RefreshCwIcon />
          </IconButton>
        )}
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto pb-8">
        {preview ? (
          <PreviewPage p={preview} busy={!!busy} onInstall={() => void install(preview.entry)} onCancel={() => setPreview(null)} />
        ) : (
          <div className="mx-auto max-w-[760px] px-4 pt-1">
            <p className="text-muted-foreground font-book px-2 pb-2 text-[12px]">
              Mods run with the app’s access: read the code in Preview first.
            </p>
            <Columns template="minmax(0,1fr) auto auto" className="divide-border-subtle border-border-subtle divide-y border-t">
              {list && !shown.length && (
                <Empty className="col-span-full py-3">No mods yet.</Empty>
              )}
              {shown.map((e) => (
                <Row
                  key={e.id}
                  e={e}
                  busy={!!busy}
                  onPreview={() => void open(e)}
                  onOpen={() => show(`file:${e.id}`)}
                  onRemove={() => void remove(e)}
                />
              ))}
            </Columns>
          </div>
        )}
      </div>
    </div>
  );
}

function Row({
  e,
  busy,
  onPreview,
  onOpen,
  onRemove,
}: {
  e: Entry;
  busy: boolean;
  onPreview: () => void;
  onOpen: () => void;
  onRemove: () => void;
}) {
  return (
    <ColumnsRow data-hub-row={e.id} className="group min-h-11 px-2 py-2">
      <div className="min-w-0 pr-2">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-[13px] font-medium">{e.name}</span>
          <span className="text-muted-foreground font-book text-[11px]">{e.kind}</span>
          {e.installed && <span className="text-green font-book text-[11px]">installed</span>}
        </div>
        <div className="text-muted-foreground font-book mt-0.5 text-[12px] leading-[1.45]">
          {e.summary} By {e.author}.
        </div>
      </div>
      <span data-col="open" className="flex">
        {e.installed && e.kind === 'panel' && (
          <Button size="xs" variant="outline" onClick={onOpen}>
            Open
          </Button>
        )}
      </span>
      <span data-col="remove" className="flex">
        {e.installed ? (
          <Button size="xs" variant="ghost" disabled={busy} onClick={onRemove}>
            Remove
          </Button>
        ) : (
          <Button size="xs" variant="outline" disabled={busy} onClick={onPreview}>
            Preview
          </Button>
        )}
      </span>
    </ColumnsRow>
  );
}

function PreviewPage({
  p,
  busy,
  onInstall,
  onCancel,
}: {
  p: Preview;
  busy: boolean;
  onInstall: () => void;
  onCancel: () => void;
}) {
  const e = p.entry;
  const github = `https://github.com/${e.repo}/tree/${e.commit}/${e.path}`;
  return (
    <div className="mx-auto flex max-w-[860px] flex-col gap-3 px-6 pt-2">
      <p className="text-[13px] leading-[1.5]">
        {e.summary} A {e.kind} by {e.author}, from{' '}
        <span className="font-mono text-[12px]">
          {e.repo}@{e.commit.slice(0, 7)}
        </span>
        .
        {e.kind === 'panel' && (
          <>
            {' '}
            It installs to <span className="font-mono text-[12px]">{p.place}</span> in your app folder.
          </>
        )}
      </p>
      <p className="border-state-waiting-edge bg-state-waiting-surface rounded-[6px] border-[0.5px] px-2.5 py-2 text-[12px] leading-[1.45]">
        This code runs inside Dispatch with the same access as its own panels: your projects, your board and the
        commands the app can run. Install it only if you have read it and it does what it says.
      </p>
      <div className="flex items-center gap-1.5">
        {e.kind === 'panel' ? (
          <Button size="sm" disabled={busy} onClick={onInstall}>
            Install {e.name}
          </Button>
        ) : (
          <span className="text-muted-foreground font-book text-[12px]">
            This window can’t use hub {e.kind}s yet.
          </span>
        )}
        <Button size="sm" variant="ghost" nativeButton={false} render={<a href={github} target="_blank" rel="noreferrer" />}>
          View on GitHub
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      {p.files.map((f) => (
        <div key={f.path} className="border-border-subtle overflow-hidden rounded-[8px] border-[0.5px]">
          <div className="border-border-subtle bg-surface-secondary flex h-7 items-center border-b-[0.5px] px-2.5 text-[11px]">
            <span className="min-w-0 flex-1 truncate font-mono">{f.path}</span>
            <span className="text-muted-foreground tabular-nums">{f.size.toLocaleString()} bytes</span>
          </div>
          <pre className="text-muted-foreground overflow-x-auto p-2.5 font-mono [font-variant-ligatures:none] text-[11px] leading-[1.5] select-text">
            {f.text ?? '(not shown: a picture, or too large to show)'}
          </pre>
        </div>
      ))}
    </div>
  );
}
