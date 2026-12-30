// A Claude Code session brought into Dispatch: what was said in it, and
// Continue. What tools did is left out, as `chat.read` leaves it.
// Opened with `show('chat', { chat })`.
import { ArrowUpIcon, EllipsisIcon, PlayIcon, SquareTerminalIcon } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Empty } from '@/components/Empty';
import { IdMarkdown, LinkedText } from '@/components/IdText';
import { carryOn, useImports } from '@/core/imports';
import type { CoreMethods } from '@/core/methods.gen';
import { call, useCoreState, useProjects } from '@/core/store';
import { placeOf } from '@/lib/chats';
import { why } from '@/panels/settings/parts';
import { useFrame } from '@/shell/frame';
import { PanelHeader } from '@/shell/layout';
import { show, usePanelArgs } from '@/shell/nav';
import { IconButton } from '@/ui/ai/icon-button';
import { Button } from '@/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/ui/dropdown-menu';

type Text = CoreMethods['chat.read']['result'];

/** What is read first, and with Earlier (the most the core reads). */
const FIRST = 60;
const ALL = 400;

/** The session to show: the one asked for, else the last one shown. */
function useTarget(): string | undefined {
  const args = usePanelArgs<{ chat?: string }>('chat');
  const [last] = useState(() => localStorage.getItem('chat.last') ?? undefined);
  useEffect(() => {
    if (args.chat) localStorage.setItem('chat.last', args.chat);
  }, [args.chat]);
  return args.chat ?? last;
}

export default function ChatPage() {
  const frame = useFrame();
  const core = useCoreState();
  const id = useTarget();
  const projects = useProjects();
  const mine = useImports().find((c) => c.id === id);
  const [read, setRead] = useState<{ id: string; limit: number; got: Text | string } | null>(null);
  const [limit, setLimit] = useState(FIRST);
  const [busy, setBusy] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const connected = core.state === 'connected';

  useEffect(() => setLimit(FIRST), [id]);
  // Again when more was said in it.
  useEffect(() => {
    if (!id || !connected) return;
    let live = true;
    call('chat.read', { chat: id, limit })
      .then((got) => live && setRead({ id, limit, got }))
      .catch((e) => live && setRead({ id, limit, got: why(e) }));
    return () => {
      live = false;
    };
  }, [id, limit, connected, mine?.updatedAtMs]);

  const got = read && read.id === id ? read.got : null;
  const text = got !== null && typeof got !== 'string' ? got : null;
  // It opens on the last word; Earlier keeps the words in view where they are.
  const below = useRef(0);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight - below.current;
  }, [text]);

  const chat = text?.chat ?? mine;
  const place = chat ? placeOf(chat.folder, projects) : null;
  const go = async () => {
    if (!id || busy) return;
    setBusy(true);
    await carryOn(id);
    setBusy(false);
  };
  const forget = async () => {
    if (!id) return;
    try {
      await call('chat.forget', { chat: id });
      show('sessions');
      toast('Removed', {
        action: { label: 'Undo', onClick: () => void call('chat.import', { chats: [id] }).then(() => show('chat', { chat: id })) },
      });
    } catch (e) {
      toast.error(why(e));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden}>
        <nav aria-label="Where" className="text-muted-foreground flex min-w-0 items-center gap-1 pl-1">
          <button type="button" className="hover:text-foreground shrink-0 font-medium" onClick={() => show('sessions')}>
            Sessions
          </button>
          <span aria-hidden>›</span>
          <span className="text-foreground truncate">{chat?.title ?? 'Claude session'}</span>
          {place && (
            <span className="font-book ml-1 shrink-0 text-[12px]" title={chat?.folder ?? undefined}>
              {place.name}
            </span>
          )}
        </nav>
        <div data-tauri-drag-region className="h-full flex-1" />
        {mine && (
          <DropdownMenu>
            <DropdownMenuTrigger render={<IconButton label="More" />}>
              <EllipsisIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => void carryOn(mine.id, true)}>Continue a copy</DropdownMenuItem>
              <DropdownMenuItem onClick={() => void forget()}>Remove</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {chat && (
          <Button size="xs" disabled={busy} onClick={() => void go()}>
            {mine?.terminal ? <SquareTerminalIcon /> : <PlayIcon />}
            {mine?.terminal ? 'Open' : 'Continue'}
          </Button>
        )}
      </PanelHeader>
      {!connected ? (
        <Empty className="m-auto">Connecting…</Empty>
      ) : !id ? (
        <Empty className="m-auto">No session.</Empty>
      ) : typeof got === 'string' ? (
        <Empty className="m-auto">{got}</Empty>
      ) : (
        <div ref={scroller} className="shadow-hairline-top min-h-0 flex-1 overflow-y-auto">
          <ol className="mx-auto flex max-w-[720px] flex-col gap-4 px-4 py-4">
            {text && limit === FIRST && text.messages.length === FIRST && (
              <li className="flex justify-center">
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    const el = scroller.current;
                    below.current = el ? el.scrollHeight - el.scrollTop : 0;
                    setLimit(ALL);
                  }}
                >
                  <ArrowUpIcon /> Earlier
                </Button>
              </li>
            )}
            {text?.messages.map((m, i) => (
              <li
                key={text.messages.length - i}
                data-who={m.who}
                title={m.at ? new Date(m.at).toLocaleString() : undefined}
                className={m.who === 'person' ? 'flex justify-end pl-16' : 'min-w-0'}
              >
                {m.who === 'person' ? (
                  <div className="bg-surface-secondary rounded-card font-book max-w-full px-3 py-1.5 text-[13px] break-words whitespace-pre-wrap">
                    <LinkedText text={m.text} />
                  </div>
                ) : (
                  <IdMarkdown content={m.text} />
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
