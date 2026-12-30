// Threads: your mail, as conversations. On the left, what waits on you
// (questions and handoffs not answered yet), then threads that reached you
// through a channel, then direct ones, each newest first with its unread
// count; on the right the thread picked, whole, with a box to reply (and its
// choices, for a question). Same data as defaults/mods/threads: the inbox
// (`message.inbox`), a thread (`message.thread`), a reply (`message.reply`).
// `show('threads', {thread})` opens one.
import { ChevronDownIcon, CircleAlertIcon } from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useState } from 'react';

import { Empty } from '@/components/Empty';
import { LinkedText, useNamed } from '@/components/IdText';
import { useLinking } from '@/components/links';
import {
  ago,
  type InboxItem,
  MAIL_EVENTS,
  type Message,
  refusal,
  sender,
  sentence,
  useCoreRead,
  useFailed,
  useInbox,
  useTeam,
} from '@/components/mail';
import { VirtualList } from '@/components/VirtualList';
import { call, useList } from '@/core/store';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { ListRow } from '@/ui/ai/list-row';
import { PromptBar } from '@/ui/ai/prompt-bar';
import { Button } from '@/ui/button';

type Thread = {
  id: string;
  latest: Message;
  unread: number;
  via: string;
  waiting: boolean;
  lost?: boolean;
};
type Row = { kind: 'group'; name: string; count: number } | { kind: 'thread'; th: Thread };

const GROUPS = ['Not delivered', 'Needs you', 'Channels', 'Direct'] as const;

function savedFolded(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem('threads.folded') ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

/** Threads from the inbox: each one's latest message, unread count, and whether it waits on you. */
function threadsOf(items: InboxItem[]): Map<string, Thread> {
  const by = new Map<string, Thread>();
  for (const { delivery, message } of items) {
    const th = by.get(message.thread) ?? {
      id: message.thread,
      latest: message,
      unread: 0,
      via: delivery.via,
      waiting: false,
    };
    if (message.createdAtMs >= th.latest.createdAtMs) th.latest = message;
    if (delivery.state === 'notified' || delivery.state === 'held') th.unread++;
    if ((message.kind === 'question' || message.kind === 'handoff') && delivery.state !== 'answered') th.waiting = true;
    by.set(message.thread, th);
  }
  return by;
}

export default function Threads() {
  const frame = useFrame();
  const args = usePanelArgs<{ thread?: string }>('threads');
  const channels = useList('channels');
  const teammates = useList<{ address?: string }>('teammates');
  const { teams } = useTeam();
  const inbox = useInbox();
  const [open, setOpen] = useState<string | null>(args.thread ?? null);
  useEffect(() => {
    if (args.thread) setOpen(args.thread);
  }, [args]);
  const [folded, setFolded] = useState(savedFolded);
  const toggle = useCallback((name: string) => {
    setFolded((f) => {
      const n = new Set(f);
      if (n.has(name)) n.delete(name);
      else n.add(name);
      try {
        localStorage.setItem('threads.folded', JSON.stringify([...n]));
      } catch {}
      return n;
    });
  }, []);

  // What you sent teammates that their core refused: its own group, and the
  // reason under the message in its thread.
  const to = useMemo(
    () =>
      teammates
        .map((x) => x.address ?? '')
        .concat(teams.flatMap((tm) => (tm.devices ?? []).filter((d) => !d.me).map((d) => `human:${d.id}`))),
    [teammates, teams]
  );
  const lost = useFailed(to);
  const failedWhy = useMemo(
    () => new Map(lost.map((x) => [x.message.id, x.delivery.reason ?? 'their core refused it'])),
    [lost]
  );

  const rows = useMemo(() => {
    const by = threadsOf(inbox.items ?? []);
    const all = [...by.values()].sort((x, y) => y.latest.createdAtMs - x.latest.createdAtMs);
    for (const x of lost) {
      if (!by.has(x.message.thread))
        all.push({ id: x.message.thread, latest: x.message, unread: 0, via: 'direct', waiting: false, lost: true });
    }
    const groups: Record<(typeof GROUPS)[number], Thread[]> = {
      'Not delivered': all.filter((x) => x.lost),
      'Needs you': all.filter((x) => x.waiting),
      Channels: all.filter((x) => !x.waiting && x.via === 'channel'),
      Direct: all.filter((x) => !x.waiting && !x.lost && x.via !== 'channel'),
    };
    const out: Row[] = [];
    for (const name of GROUPS) {
      const list = groups[name];
      if (!list.length) continue;
      out.push({ kind: 'group', name, count: list.length });
      if (!folded.has(name)) for (const th of list) out.push({ kind: 'thread', th });
    }
    return out;
  }, [inbox.items, lost, folded]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Threads">
        {channels.length > 0 && (
          <span className="text-muted-foreground font-book text-[12px] tabular-nums">
            {channels.length} {channels.length === 1 ? 'channel' : 'channels'}
          </span>
        )}
        <div data-tauri-drag-region className="h-full flex-1" />
      </PanelHeader>
      <div className="border-border-subtle flex min-h-0 flex-1 border-t-[0.5px]">
        <div className="border-border-subtle flex w-[300px] shrink-0 flex-col border-r-[0.5px] pt-1">
          {inbox.items !== null && rows.length === 0 ? (
            <Empty>No mail.</Empty>
          ) : (
            <VirtualList
              label="Threads"
              className="px-1.5 pb-2"
              items={rows}
              size={(r) => (r.kind === 'group' ? 28 : 32)}
              itemKey={(r) => (r.kind === 'group' ? `g:${r.name}` : r.th.id)}
              render={(r) =>
                r.kind === 'group' ? (
                  <GroupLine name={r.name} count={r.count} folded={folded.has(r.name)} onToggle={toggle} />
                ) : (
                  <ThreadRow th={r.th} selected={r.th.id === open} onOpen={setOpen} />
                )
              }
            />
          )}
          {inbox.error && <Failure text={`The inbox could not be read: ${inbox.error}`} />}
        </div>
        <div className="flex min-w-0 flex-1 flex-col">
          {open ? (
            <ThreadView key={open} thread={open} me={inbox.me} failedWhy={failedWhy} onSent={inbox.refresh} />
          ) : (
            <Empty className="m-auto">No thread open.</Empty>
          )}
        </div>
      </div>
    </div>
  );
}

const GroupLine = memo(function GroupLine({
  name,
  count,
  folded,
  onToggle,
}: {
  name: string;
  count: number;
  folded: boolean;
  onToggle: (name: string) => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={!folded}
      onClick={() => onToggle(name)}
      className="text-muted-foreground hover:text-foreground flex h-7 w-full items-center gap-1.5 px-2 text-[11px] font-medium"
    >
      <ChevronDownIcon aria-hidden className={cn('size-3 transition-transform', folded && '-rotate-90')} />
      {name}
      <span className="font-book tabular-nums">{count}</span>
    </button>
  );
});

const ThreadRow = memo(function ThreadRow({
  th,
  selected,
  onOpen,
}: {
  th: Thread;
  selected: boolean;
  onOpen: (id: string) => void;
}) {
  const m = th.latest;
  const body = useNamed(m.body);
  return (
    <ListRow
      role="listitem"
      data-thread={th.id}
      className="h-8 px-2"
      selected={selected}
      onClick={() => onOpen(th.id)}
      id={m.who ? <span className="text-[12px]">{sender(m)}</span> : undefined}
      title={<span className={cn(!th.unread && 'font-book text-(--text-secondary)')}>{body}</span>}
      trailing={
        th.unread > 0 ? (
          <span className="bg-primary text-primary-foreground flex h-4 min-w-4 items-center justify-center rounded-[4px] px-1 text-[11px] tabular-nums">
            {th.unread}
          </span>
        ) : undefined
      }
      date={ago(m.createdAtMs)}
    />
  );
});

function Failure({ text }: { text: string }) {
  return (
    <div className="text-state-failed font-book flex items-start gap-1.5 px-2 py-1.5 text-[12px]">
      <CircleAlertIcon className="mt-[2px] size-3.5 shrink-0" />
      {text}
    </div>
  );
}

/** One thread, whole, oldest first, with its choices and the reply box. */
function ThreadView({
  thread,
  me,
  failedWhy,
  onSent,
}: {
  thread: string;
  me: string | null;
  failedWhy: Map<string, string>;
  onSent: () => void;
}) {
  const read = useCoreRead(
    () => call('message.thread', { message: thread }).then((r) => r.messages as Message[]),
    MAIL_EVENTS,
    thread
  );
  const linking = useLinking();
  const messages = read.data;
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const last = messages?.[messages.length - 1];
  const answered = !!last && !!messages?.some((x) => x.replyTo === last.id);

  // Replies to the thread's latest message, with a choice when one is given.
  const reply = async (text: string, choice?: string) => {
    const body = text.trim();
    if (!last || (!body && !choice)) return;
    setSending(true);
    try {
      await call(
        'message.reply',
        choice ? { message: last.id, body: body || sentence(choice), choice } : { message: last.id, body }
      );
      setDraft('');
      setError(null);
      read.refresh();
      onSent();
    } catch (e) {
      setError(`Not sent: ${refusal(e)}`);
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-[720px] flex-col gap-4 px-4 py-4">
          {read.error && <Failure text={read.error} />}
          {messages?.map((m) => (
            <article key={m.id} className="flex flex-col gap-1">
              <div className="flex items-baseline gap-2 text-[12px]">
                <span className="font-medium">{m.from === me ? 'You' : sender(m)}</span>
                {m.kind !== 'message' && <span className="text-muted-foreground font-book">{m.kind}</span>}
                <span className="text-muted-foreground font-book ml-auto text-[11px] tabular-nums">
                  {ago(m.createdAtMs)}
                </span>
              </div>
              <p className="font-book text-[13px] leading-[1.55] whitespace-pre-wrap">
                <LinkedText text={m.body} />
              </p>
              {failedWhy.has(m.id) && (
                <p className="text-state-failed font-book text-[12px]">Not delivered: {failedWhy.get(m.id)}</p>
              )}
              {m.choice && <p className="text-primary font-book text-[12px]">Chose {sentence(m.choice)}</p>}
            </article>
          ))}
          {last?.choices?.length && !answered ? (
            <div className="flex flex-wrap gap-1">
              {last.choices.map((c, i) => (
                <Button
                  key={c}
                  size="xs"
                  variant={i === 0 ? 'default' : 'ghost'}
                  disabled={sending}
                  onClick={() => void reply('', c)}
                >
                  {sentence(c)}
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-1.5 px-4 pb-3">
        {error && <Failure text={error} />}
        <PromptBar
          value={draft}
          onChange={setDraft}
          onSubmit={() => void reply(draft)}
          disabled={sending || !last}
          placeholder="Reply"
          ariaLabel="Reply to the thread"
          {...linking}
        />
      </div>
    </>
  );
}
