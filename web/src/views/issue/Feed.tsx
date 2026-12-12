// The activity feed: history lines (who changed what) between comment
// threads, oldest first, with the composer at the bottom. A thread is a
// card: its root, its replies, and a reply box; its author can edit or
// delete a comment, anyone resolves a thread at its root, and every comment
// takes emoji reactions. `@` in a composer suggests people.
import {
  CheckCircle2Icon,
  CircleAlertIcon,
  MoreHorizontalIcon,
  PencilIcon,
  SmilePlusIcon,
  Trash2Icon,
  Undo2Icon,
} from 'lucide-react';
import { lazy, memo, Suspense, useMemo, useRef, useState } from 'react';

import { PriorityGlyph, StatusGlyph } from '@/components/task-glyphs';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover';
import { PersonAvatar, priorityName, type PropertyOption, statusName, usePeopleOptions } from '@/ui/properties';
import { Textarea } from '@/ui/textarea';

import {
  type ActivityItem,
  type Comment,
  emojiOf,
  handleOf,
  insertMention,
  mentionAt,
  mergeActivity,
  phrase,
  type Thread,
} from './activity';
import type { IssueActions, IssueData, Reactions } from './data';
import { Ago, Section, useRun, who } from './parts';

const CommentMarkdown = lazy(() => import('./CommentMarkdown'));

function Body({ text }: { text: string }) {
  return (
    <div className="dispatch-md font-book text-[13px] leading-[1.55] [overflow-wrap:anywhere]">
      <Suspense fallback={<p className="whitespace-pre-wrap">{text}</p>}>
        <CommentMarkdown content={text} />
      </Suspense>
    </div>
  );
}

// ---------------------------------------------------------------- reactions

export const EMOJI = ['👍', '👎', '❤️', '🎉', '😄', '😕', '👀', '🚀'];

/** The emoji picker behind a smile button. */
export function ReactionPicker({ onPick, align = 'start' }: { onPick: (emoji: string) => void; align?: 'start' | 'end' }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="icon-xs" aria-label="Add reaction" title="Add reaction" />}>
        <SmilePlusIcon />
      </PopoverTrigger>
      <PopoverContent align={align} className="flex w-auto gap-0.5 p-1">
        {EMOJI.map((e) => (
          <Button
            key={e}
            variant="ghost"
            size="icon-sm"
            aria-label={`React ${e}`}
            className="text-[15px]"
            onClick={() => {
              setOpen(false);
              onPick(e);
            }}
          >
            {e}
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

/** Reaction chips, each toggling the viewer's own; `add` puts the picker after them. */
export function ReactionBar({
  target,
  reactions,
  me,
  onToggle,
  className,
  add = true,
}: {
  target: string;
  reactions?: Reactions;
  me: string | null;
  onToggle: (target: string, emoji: string) => void;
  className?: string;
  add?: boolean;
}) {
  const mine = (people: string[]) => !!me && (people.includes(me) || people.includes(handleOf(me)));
  const shown = Object.entries(reactions ?? {}).filter(([, people]) => people.length > 0);
  if (!add && shown.length === 0) return null;
  return (
    <div className={cn('flex flex-wrap items-center gap-1', className)}>
      {shown.map(([emoji, people]) => (
        <Button
          key={emoji}
          variant="outline"
          size="xs"
          aria-pressed={mine(people)}
          title={people.map(who).join(', ')}
          onClick={() => onToggle(target, emoji)}
          className={cn('h-6 gap-1 px-1.5 tabular-nums', mine(people) && 'border-primary/40 bg-primary/10 text-primary')}
        >
          <span className="text-[13px] leading-none">{emojiOf(emoji)}</span>
          {people.length}
        </Button>
      ))}
      {add && <ReactionPicker onPick={(e) => onToggle(target, e)} />}
    </div>
  );
}

// ---------------------------------------------------------------- composer

/** A Markdown box with `@` suggestions; ⌘⏎ sends. */
export function Composer({
  placeholder,
  people,
  initial = '',
  submitLabel = 'Comment',
  onSubmit,
  onCancel,
  autoFocus,
  compact,
}: {
  placeholder: string;
  people: PropertyOption[];
  initial?: string;
  submitLabel?: string;
  onSubmit: (body: string) => Promise<boolean>;
  onCancel?: () => void;
  autoFocus?: boolean;
  compact?: boolean;
}) {
  const [text, setText] = useState(initial);
  const [caret, setCaret] = useState(initial.length);
  const [pick, setPick] = useState(0);
  const [sending, setSending] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const at = mentionAt(text, caret);
  const matches = useMemo(() => {
    if (!at) return [];
    const q = at.query.toLowerCase();
    return people
      .filter((p) => [p.label, p.value, ...(p.keywords ?? [])].some((w) => handleOf(w).toLowerCase().includes(q)))
      .slice(0, 6);
  }, [at, people]);
  const choose = (p: PropertyOption) => {
    if (!at) return;
    const next = insertMention(text, at.start, caret, handleOf(p.value));
    setText(next.text);
    setCaret(next.caret);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(next.caret, next.caret);
    });
  };
  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    const ok = await onSubmit(body);
    setSending(false);
    if (ok) {
      setText('');
      setCaret(0);
    }
  };
  const track = (el: HTMLTextAreaElement) => {
    setCaret(el.selectionStart);
    setPick(0);
  };
  return (
    <div className="bg-field shadow-inset-field relative flex flex-col rounded-[8px]">
      <Textarea
        ref={ref}
        variant="borderless"
        autoFocus={autoFocus}
        value={text}
        placeholder={placeholder}
        aria-label={placeholder}
        disabled={sending}
        onChange={(e) => {
          setText(e.target.value);
          track(e.target);
        }}
        onSelect={(e) => track(e.currentTarget)}
        onKeyDown={(e) => {
          if (matches.length > 0) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              setPick((i) => (i + (e.key === 'ArrowDown' ? 1 : matches.length - 1)) % matches.length);
              return;
            }
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault();
              choose(matches[pick] ?? matches[0]);
              return;
            }
          }
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void send();
          } else if (e.key === 'Escape' && onCancel) {
            onCancel();
          }
        }}
        className={cn('resize-none px-3 pt-2 text-[13px] outline-none!', compact ? 'min-h-9' : 'min-h-16')}
      />
      {matches.length > 0 && (
        <div
          role="listbox"
          aria-label="Mention someone"
          className="bg-popover shadow-overlay absolute top-full left-2 z-20 mt-1 flex w-56 flex-col rounded-[8px] p-1"
        >
          {matches.map((p, i) => (
            <Button
              key={p.value}
              role="option"
              aria-selected={i === pick}
              variant="ghost"
              size="sm"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(p)}
              className={cn('text-foreground h-7 justify-start gap-2 px-1.5 font-normal', i === pick && 'bg-surface-hover')}
            >
              <PersonAvatar address={p.value} />
              <span className="truncate">{p.label}</span>
              <span className="text-muted-foreground font-book ml-auto text-[11px]">@{handleOf(p.value)}</span>
            </Button>
          ))}
        </div>
      )}
      <div className="flex items-center justify-end gap-1 px-1.5 pb-1.5">
        {onCancel && (
          <Button variant="ghost" size="xs" onClick={onCancel}>
            Cancel
          </Button>
        )}
        <Button size="xs" disabled={!text.trim() || sending} onClick={() => void send()}>
          {submitLabel}
        </Button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- threads

function CommentView({
  c,
  root,
  resolved,
  data,
  actions,
  people,
}: {
  c: Comment;
  root: boolean;
  resolved?: boolean;
  data: IssueData;
  actions: IssueActions;
  people: PropertyOption[];
}) {
  const run = useRun();
  const [editing, setEditing] = useState(false);
  const own = !data.me || c.author === data.me || handleOf(c.author) === handleOf(data.me);
  return (
    <div className="group/comment flex flex-col gap-1 px-3 py-2.5">
      <div className="flex h-5 items-center gap-1.5 text-[12px]">
        <PersonAvatar address={c.author} />
        <span className="text-foreground font-medium">{who(c.author)}</span>
        <Ago ms={c.createdMs} />
        {c.edited && !c.deleted && <span className="text-muted-foreground font-book">(edited)</span>}
        <div className="flex-1" />
        <div className="flex items-center opacity-0 group-hover/comment:opacity-100 focus-within:opacity-100 has-[[data-popup-open]]:opacity-100">
          {!c.deleted && <ReactionPicker align="end" onPick={(e) => void run('Reaction not saved', actions.react(`comment:${c.id}`, e))} />}
          {root && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={resolved ? 'Reopen thread' : 'Resolve thread'}
              title={resolved ? 'Reopen thread' : 'Resolve thread'}
              onClick={() => void run('Not changed', actions.resolve(c.id, !resolved))}
            >
              {resolved ? <Undo2Icon /> : <CheckCircle2Icon />}
            </Button>
          )}
          {own && !c.deleted && (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="ghost" size="icon-xs" aria-label="Comment actions" />}>
                <MoreHorizontalIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-36">
                <DropdownMenuItem onClick={() => setEditing(true)}>
                  <PencilIcon /> Edit
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => void run('Not deleted', actions.deleteComment(c.id))}
                >
                  <Trash2Icon /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      </div>
      {editing ? (
        <Composer
          autoFocus
          compact
          people={people}
          initial={c.body}
          placeholder="Edit comment"
          submitLabel="Save"
          onCancel={() => setEditing(false)}
          onSubmit={async (body) => {
            const ok = await run('Not saved', actions.editComment(c.id, body));
            if (ok) setEditing(false);
            return ok;
          }}
        />
      ) : c.deleted ? (
        <p className="text-muted-foreground font-book text-[13px] italic">This comment was deleted.</p>
      ) : (
        <div className="pl-[22px]">
          <Body text={c.body} />
        </div>
      )}
      {!c.deleted && !editing && (
        <ReactionBar
          add={false}
          className="pl-[22px]"
          target={`comment:${c.id}`}
          reactions={data.reactions[`comment:${c.id}`]}
          me={data.me}
          onToggle={(target, emoji) => void run('Reaction not saved', actions.react(target, emoji))}
        />
      )}
    </div>
  );
}

function ThreadView({ thread, data, actions, people }: { thread: Thread; data: IssueData; actions: IssueActions; people: PropertyOption[] }) {
  const run = useRun();
  const resolved = !!thread.root.resolved;
  const [open, setOpen] = useState(!resolved);
  const [replying, setReplying] = useState(false);
  if (resolved && !open)
    return (
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setOpen(true)}
        className="text-muted-foreground hover:text-foreground border-border-subtle my-1 h-8 justify-start gap-2 rounded-[8px] border-[0.5px] px-3 font-normal"
      >
        <CheckCircle2Icon className="text-primary" />
        <span className="truncate">
          Resolved thread · {who(thread.root.author)}: {thread.root.body.split('\n')[0] || 'deleted comment'}
        </span>
        {thread.replies.length > 0 && <span className="font-book ml-auto">{thread.replies.length} replies</span>}
      </Button>
    );
  return (
    <div className={cn('bg-card border-border-subtle my-1.5 flex flex-col rounded-[8px] border-[0.5px]', resolved && 'opacity-80')}>
      <CommentView c={thread.root} root resolved={resolved} data={data} actions={actions} people={people} />
      {thread.replies.map((r) => (
        <div key={r.id} className="border-border-subtle border-t-[0.5px]">
          <CommentView c={r} root={false} data={data} actions={actions} people={people} />
        </div>
      ))}
      <div className="border-border-subtle border-t-[0.5px] px-3 py-2">
        {replying ? (
          <Composer
            autoFocus
            compact
            people={people}
            placeholder="Leave a reply…"
            submitLabel="Reply"
            onCancel={() => setReplying(false)}
            onSubmit={async (body) => {
              const ok = await run('Reply not sent', actions.comment(body, thread.root.id));
              if (ok) setReplying(false);
              return ok;
            }}
          />
        ) : (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => setReplying(true)}
            className="text-muted-foreground hover:text-foreground -ml-1.5 font-normal"
          >
            Leave a reply…
          </Button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- history lines

const EventLine = memo(function EventLine({ item, data }: { item: ActivityItem & { type: 'event' }; data: IssueData }) {
  const name = (id: string) => {
    const t = data.siblings.find((x) => x.id === id);
    return t ? `${t.key ?? ''} ${String(t.fields.title ?? '')}`.trim() || 'a task' : 'a task';
  };
  const p = phrase(item.change, { status: statusName, priority: priorityName, person: who, task: name });
  const f = item.change.field;
  const glyph =
    f === 'status' ? (
      <StatusGlyph status={String(item.change.new ?? 'backlog')} />
    ) : f === 'priority' ? (
      <PriorityGlyph priority={String(item.change.new ?? 'none')} />
    ) : (
      <PersonAvatar address={item.actor} />
    );
  return (
    <div className="text-muted-foreground font-book flex min-h-7 items-center gap-2 px-3 text-[12px]">
      <span className="flex size-4 shrink-0 items-center justify-center">{glyph}</span>
      <span className="min-w-0 truncate">
        <span className="text-foreground font-medium">{who(item.actor)}</span> {p.verb}
        {p.from !== undefined && p.to !== undefined && f !== 'title' ? (
          <>
            {' '}
            from <span className="text-foreground">{p.from || 'none'}</span> to <span className="text-foreground">{p.to}</span>
          </>
        ) : p.to !== undefined ? (
          <>
            {' '}
            <span className="text-foreground">{p.to}</span>
          </>
        ) : null}
      </span>
      <span aria-hidden>·</span>
      <Ago ms={item.atMs} />
    </div>
  );
});

/** A legacy flat comment or agent record (`task.comment`, findings): read-only. */
function RecordCard({ item }: { item: ActivityItem & { type: 'record' } }) {
  const finding = item.kind === 'finding';
  return (
    <div className="bg-card border-border-subtle my-1.5 flex flex-col gap-1 rounded-[8px] border-[0.5px] px-3 py-2.5">
      <div className="flex h-5 items-center gap-1.5 text-[12px]">
        <PersonAvatar address={item.actor} />
        <span className="text-foreground font-medium">{who(item.actor)}</span>
        {item.kind !== 'comment' && <span className={cn('text-muted-foreground', finding && 'text-state-working')}>{item.kind}</span>}
        <Ago ms={item.atMs} />
      </div>
      <div className={cn('pl-[22px]', finding && 'border-state-working ml-[22px] border-l-2 pl-2')}>
        <Body text={item.text} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- the feed

export function ActivityFeed({ data, actions }: { data: IssueData; actions: IssueActions }) {
  const run = useRun();
  const fallback = usePeopleOptions(data.me ?? undefined);
  const people = data.people ?? fallback;
  const items = useMemo(() => {
    if (data.history || data.threads) return mergeActivity(data.history ?? [], data.threads ?? []);
    // Until the history is read (or if it can't be): the records the store has.
    return mergeActivity(
      data.task.records.map((r) => ({ seq: r.seq, atMs: r.atMs, actor: r.actor, task: data.task.id, what: 'record', record: r })),
      []
    );
  }, [data.history, data.threads, data.task]);

  return (
    <Section title="Activity" className="mt-8">
      {data.readError && (
        <div className="text-state-failed font-book flex items-start gap-1.5 px-3 py-1 text-[12px]">
          <CircleAlertIcon className="mt-[2px] size-3.5 shrink-0" />
          Part of the activity could not be read: {data.readError}
        </div>
      )}
      <div className="flex flex-col">
        {items.map((it) =>
          it.type === 'event' ? (
            <EventLine key={it.key} item={it} data={data} />
          ) : it.type === 'record' ? (
            <RecordCard key={it.key} item={it} />
          ) : (
            <ThreadView key={it.key} thread={it.thread} data={data} actions={actions} people={people} />
          )
        )}
      </div>
      <div className="mt-3">
        <Composer
          people={people}
          placeholder="Leave a comment…"
          onSubmit={(body) => run('Comment not sent', actions.comment(body))}
        />
      </div>
    </Section>
  );
}
