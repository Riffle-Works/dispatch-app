// Bringing Claude Code sessions into Dispatch: the ones on this machine, by
// project, found by what was said in them. A click picks one; one already here
// shows its check and cannot be picked twice. Cloud ones come down through
// Claude Code's own picker (`claude --teleport`), in the project's folder.
import { CheckIcon, CloudIcon, SearchIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Empty } from '@/components/Empty';
import { ago } from '@/components/followups';
import { VirtualList } from '@/components/VirtualList';
import type { CoreMethods } from '@/core/methods.gen';
import { call, useCoreState, useProjects } from '@/core/store';
import { type Group, groupChats, pickedOf, toggle, toggleGroup } from '@/lib/chats';
import { machineOf } from '@/lib/place';
import { cn } from '@/lib/utils';
import { why } from '@/panels/settings/parts';
import { closeImport, useImportOpen } from '@/shell/import-chats';
import { openTerminal } from '@/panels/terminal/open';
import { show } from '@/shell/nav';
import { ListRow } from '@/ui/ai/list-row';
import { Button } from '@/ui/button';
import { Checkbox } from '@/ui/checkbox';
import { Dialog, DialogChrome, DialogContent, DialogFooter, DialogTitle } from '@/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/ui/input-group';
import { Spinner } from '@/ui/spinner';

type Found = CoreMethods['chat.search']['result'];
type Chat = Found['chats'][number];
type Row = { kind: 'group'; g: Group<Chat> } | { kind: 'chat'; c: Chat };

/** The most one search shows. */
const MOST = 500;

/** The sessions that hold `query`, the last answer staying while the next is read. */
function useFound(open: boolean, query: string) {
  const [found, setFound] = useState<{ query: string; got: Found | string } | null>(null);
  useEffect(() => {
    if (!open) return setFound(null);
    let live = true;
    const t = setTimeout(
      () => {
        call('chat.search', { query, limit: MOST, mine: true })
          .then((got) => live && setFound({ query, got }))
          .catch((e) => live && setFound({ query, got: why(e) }));
      },
      query === '' ? 0 : 300
    );
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [open, query]);
  return { got: found?.got ?? null, busy: found?.query !== query };
}

async function fromCloud(cwd: string, name: string) {
  try {
    const command = `exec "\${SHELL:-/bin/zsh}" -lc 'exec claude --teleport'`;
    const t = await call('terminal.run', { command, cwd, name: 'cloud' });
    closeImport();
    openTerminal(t.id);
  } catch (e) {
    toast.error(`${name}: ${why(e)}`);
  }
}

export default function ImportChats() {
  const open = useImportOpen();
  const projects = useProjects();
  const on = machineOf(useCoreState());
  const [words, setWords] = useState('');
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const { got, busy: looking } = useFound(open, words.trim());
  useEffect(() => {
    if (!open) return;
    setWords('');
    setPicked(new Set());
    setBusy(false);
  }, [open]);

  const chats = got !== null && typeof got !== 'string' ? got.chats : null;
  const rows = useMemo<Row[]>(
    () =>
      groupChats(chats ?? [], projects).flatMap((g): Row[] => [
        { kind: 'group', g },
        ...g.chats.map((c): Row => ({ kind: 'chat', c })),
      ]),
    [chats, projects]
  );
  const folders = projects.filter((p) => p.path);

  const bring = async () => {
    if (picked.size === 0 || busy) return;
    setBusy(true);
    try {
      const r = await call('chat.import', { chats: [...picked] });
      closeImport();
      if (r.chats.length === 1) show('chat', { chat: r.chats[0].id });
      else show('sessions');
    } catch (e) {
      toast.error(why(e));
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && closeImport()}>
      <DialogContent className="h-[min(600px,calc(100%-4rem))] sm:max-w-[640px]">
        <DialogChrome>
          <DialogTitle className="text-[12px] font-medium">Claude sessions{on && ` on ${on}`}</DialogTitle>
        </DialogChrome>
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            void bring();
          }}
        >
          <div className="px-4 pb-2">
            <InputGroup className="h-8">
              <InputGroupAddon>{looking ? <Spinner className="size-3.5" /> : <SearchIcon aria-hidden />}</InputGroupAddon>
              <InputGroupInput
                autoFocus
                value={words}
                onChange={(e) => setWords(e.target.value)}
                placeholder="Search"
                aria-label="Search Claude sessions"
              />
            </InputGroup>
          </div>
          {typeof got === 'string' ? (
            <Empty className="text-state-failed m-auto">{got}</Empty>
          ) : chats?.length === 0 ? (
            <Empty className="m-auto">None</Empty>
          ) : (
            <VirtualList
              label="Claude sessions"
              className="px-2"
              tabStops
              items={rows}
              size={(r) => (r.kind === 'group' ? 34 : 32)}
              itemKey={(r) => (r.kind === 'group' ? `g:${r.g.key}` : r.c.id)}
              render={(r) =>
                r.kind === 'group' ? (
                  <GroupRow g={r.g} picked={picked} onPick={() => setPicked((p) => toggleGroup(r.g.chats, p))} />
                ) : (
                  <ChatRow c={r.c} picked={picked.has(r.c.id)} onPick={() => setPicked((p) => toggle(r.c.id, p))} />
                )
              }
            />
          )}
          <DialogFooter
            className="shadow-hairline-top"
            leading={
              folders.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="sm" />}>
                    <CloudIcon /> Cloud
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="max-h-72">
                    {folders.map((p) => (
                      <DropdownMenuItem key={p.id} onClick={() => void fromCloud(p.path!, p.name ?? 'Project')}>
                        {p.name || 'Unnamed project'}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )
            }
          >
            <Button type="submit" size="sm" disabled={picked.size === 0 || busy}>
              Import{picked.size > 0 && <span className="tabular-nums">{picked.size}</span>}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function GroupRow({ g, picked, onPick }: { g: Group<Chat>; picked: ReadonlySet<string>; onPick: () => void }) {
  const state = pickedOf(g.chats, picked);
  const all = g.chats.every((c) => c.imported);
  return (
    <div
      className="text-muted-foreground flex h-[34px] items-end gap-2 px-2 pb-1.5 text-[12px] font-medium"
      title={/^(\/|[A-Z]:)/i.test(g.key) ? g.key : undefined}
    >
      <span className="flex size-4 items-center justify-center">
        {!all && (
          <Checkbox
            aria-label={`All of ${g.name}`}
            checked={state === 'all'}
            indeterminate={state === 'some'}
            onCheckedChange={onPick}
          />
        )}
      </span>
      <span className="truncate">{g.name}</span>
      <span className="font-book tabular-nums">{g.chats.length}</span>
    </div>
  );
}

function ChatRow({ c, picked, onPick }: { c: Chat; picked: boolean; onPick: () => void }) {
  return (
    <ListRow
      role="listitem"
      data-chat={c.id}
      className={cn('h-8 px-2', c.imported && 'opacity-50 hover:bg-transparent')}
      selected={picked}
      select={
        <span className="flex size-4 shrink-0 items-center justify-center">
          {c.imported ? (
            <CheckIcon aria-label="Imported" className="text-muted-foreground size-3.5" />
          ) : (
            <Checkbox tabIndex={-1} aria-label={c.title} checked={picked} onClick={(e) => e.stopPropagation()} onCheckedChange={onPick} />
          )}
        </span>
      }
      title={
        <span className="flex min-w-0 items-baseline gap-2">
          <span className={cn('truncate', c.snippet && 'max-w-[50%] shrink-0')}>{c.title}</span>
          {c.snippet && (
            <span className="text-muted-foreground font-book min-w-0 truncate text-[12px]">{c.snippet}</span>
          )}
        </span>
      }
      date={ago(c.updatedAtMs)}
      onClick={c.imported ? undefined : onPick}
    />
  );
}
