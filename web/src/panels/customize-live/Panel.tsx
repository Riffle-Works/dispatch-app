// Live (defaults/mods/customize-live): what changed in the app folder while
// the window is open, newest first. The window reloads each file as it is
// saved (the agent's or anyone's); here each change says what it touched and
// whether it loads now (compiled as the window loads it), with Undo (the file
// back as it was, or settings back key by key) and Ask the agent.
import { ChevronRightIcon } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Empty } from '@/components/Empty';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { useFrame } from '@/shell/frame';
import { Button } from '@/ui/button';

import { ask, type Change, firstLine, inFolder, undo, useArea } from '../customize/area';
import { ago, clock, Dot, Heading, PathLine } from '../customize/bits';

const WORDS: Record<Change['state'], string> = {
  loaded: 'Loaded',
  failed: 'Not loading',
  gone: 'Gone',
  saved: 'Saved',
};

const what = (c: Change) => (c.kind === 'settings' ? `Settings: ${c.name}` : `The ${c.name} panel`);

export default function CustomizeLive() {
  const frame = useFrame();
  const changes = useArea((a) => a.changes);
  const dir = useArea((a) => a.dir);
  // "2m ago" moves on: draw again now and then (nothing else ticks).
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 20000);
    return () => clearInterval(t);
  }, []);
  const failing = changes.filter((c) => !c.undone && c.state === 'failed').length;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Live">
        <div data-tauri-drag-region className="h-full flex-1" />
        {changes.length > 0 && (
          <span className="text-muted-foreground font-book px-1 text-[12px] tabular-nums">
            {changes.length} change{changes.length === 1 ? '' : 's'}
            {failing > 0 && <span className="text-state-failed">, {failing} not loading</span>}
          </span>
        )}
      </PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
        <Heading about="since the window opened">Changes</Heading>
        {changes.length === 0 ? (
          <>
            <Empty>
              Nothing has changed yet. As files in the app folder are saved, by the agent or by you, the
              window reloads them and each change shows here with undo.
            </Empty>
            <PathLine className="px-2" path={dir} />
          </>
        ) : (
          changes.map((c) => <ChangeRow key={c.n} c={c} now={now} />)
        )}
      </div>
    </div>
  );
}

function ChangeRow({ c, now }: { c: Change; now: number }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const err = !c.undone && c.error;
  const undoable = !c.undone && (c.kind === 'panel' || (c.keys ?? []).some((k) => k.before !== undefined));
  const doUndo = async () => {
    setBusy(true);
    setError(null);
    try {
      await undo(c);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      data-slot="live-change"
      className={cn(
        'group/change hover:bg-surface-hover rounded-control flex flex-col px-2 py-1.5',
        c.undone && 'opacity-60'
      )}
    >
      <div className="flex h-5 items-center gap-2 text-[13px]">
        <Dot state={c.undone ? 'undone' : c.state} />
        <span className="min-w-0 truncate font-medium">{what(c)}</span>
        <span
          className={cn(
            'font-book shrink-0 text-[12px]',
            !c.undone && c.state === 'failed' ? 'text-state-failed' : 'text-muted-foreground'
          )}
        >
          {c.undone ? 'Undone' : WORDS[c.state]}
        </span>
        <span className="flex-1" />
        <div className="hidden items-center gap-0.5 group-hover/change:flex group-focus-within/change:flex">
          {undoable && (
            <Button size="xs" variant="ghost" disabled={busy} onClick={() => void doUndo()}>
              Undo
            </Button>
          )}
          {!c.undone && c.kind === 'panel' && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() =>
                ask(
                  err
                    ? `The ${c.name} panel (panels/${c.name}/panel.tsx) does not load: ${firstLine(err)}. Fix it.`
                    : `In the ${c.name} panel (panels/${c.name}/panel.tsx), `
                )
              }
            >
              {err ? 'Ask the agent to fix it' : 'Ask the agent'}
            </Button>
          )}
        </div>
        <span className="text-muted-foreground font-book shrink-0 text-[11px] tabular-nums">
          {clock(c.atMs)} · {ago(c.atMs, now)}
        </span>
      </div>
      <div className="text-muted-foreground flex min-w-0 items-center gap-2 pl-4 text-[11px]">
        <span className="w-12 shrink-0">
          {c.kind === 'settings'
            ? 'changed'
            : c.state === 'gone'
              ? 'removed'
              : c.before === null
                ? 'added'
                : 'edited'}
        </span>
        <span className="min-w-0 truncate font-mono">
          {c.kind === 'settings'
            ? (c.keys ?? [])
                .map((k) => `${k.path}: ${JSON.stringify(k.before)} → ${JSON.stringify(k.after)}`)
                .join(', ')
            : inFolder(c.path)}
        </span>
      </div>
      {err && (
        <button
          type="button"
          onClick={() => setOpen(!open)}
          className="text-state-failed flex items-start gap-1 pt-0.5 pl-3 text-left text-[12px]"
        >
          <ChevronRightIcon
            className={cn('mt-0.5 size-3 shrink-0 transition-transform', open && 'rotate-90')}
          />
          {open ? (
            <span className="font-mono text-[11px] whitespace-pre-wrap">{err}</span>
          ) : (
            <span className="min-w-0 truncate">{firstLine(err)}</span>
          )}
        </button>
      )}
      {error && <p className="text-state-failed pl-4 text-[12px]">Undo failed: {error}</p>}
    </div>
  );
}
