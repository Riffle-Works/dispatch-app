// One ask, answered where it shows: the question in plain words, one line of
// what it will do, who asks (the task, by name), then Allow / Deny, or a reply
// box for a question. An agent out of usage says when it resets, with Try
// again or Leave stopped. Details lists the whole request, open when the words
// above leave anything out; Allow waits until the request is read. A teammate's
// agent that wants to reach yours shows every message it sent, whole, and which
// agent of yours it is for. The same card is pinned
// above the Overseer's composer, in Needs you, in a run's row and on its page.
import { CheckIcon, ChevronRightIcon, HourglassIcon, ShieldQuestionIcon, UsersIcon } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { answer, useNamer } from '@/components/attention';
import { actionFields, askChoiceLabel, askChoices, askDetails, askView, isOverseerAction } from '@/components/asks';
import type { Shown } from '@/components/connections';
import { returnToMessageBox } from '@/components/message-box';
import { useItemLimit } from '@/components/usage';
import { call, type Item } from '@/core/store';
import { cn } from '@/lib/utils';
import { openTaskModal } from '@/shell/task-modal';
import { Button } from '@/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/ui/collapsible';
import { Input } from '@/ui/input';

const DONE: Record<string, string> = {
  allow: 'Allowed',
  approve: 'Allowed',
  'approve-session': 'Allowed for this session',
  deny: 'Denied',
  reply: 'Replied',
  retry: 'Trying again',
  stop: 'Left stopped',
};

/** A gate's whole input (the item holds a summary cut short), null when it
 *  cannot be read, whether the read is over, and whether it failed. A question reads nothing. */
function useGateInput(it: Item) {
  const gate = it.kind === 'gate' || it.kind === 'proposal' ? it.item : null;
  const action = isOverseerAction(it);
  // Kept with the gate it was read for: a card shown for another gate starts unread.
  const [got, setGot] = useState<{ gate: string; input: Record<string, unknown> | null; failed: boolean } | null>(null);
  useEffect(() => {
    if (gate === null) return;
    let on = true;
    let input: Record<string, unknown> | null = null;
    let failed = false;
    void call('gate.get', { gate })
      .then((r) => {
        const data = r.gate.data as { input?: unknown; action?: unknown } | null | undefined;
        const i = action ? data?.action : data?.input;
        if (i && typeof i === 'object' && !Array.isArray(i)) input = i as Record<string, unknown>;
        // Its title is a summary: never allowed on that alone.
        if (action && actionFields(input).length === 0) failed = true;
      })
      .catch(() => {
        failed = true;
      })
      .finally(() => on && setGot({ gate, input, failed }));
    return () => {
      on = false;
    };
  }, [gate, action]);
  if (gate === null) return { input: null, read: true, failed: false };
  const mine = got?.gate === gate ? got : null;
  return { input: mine?.input ?? null, read: mine !== null, failed: mine?.failed ?? false };
}

/** Who asks: the task by name, opening the task (never a terminal). */
function Who({ it, who }: { it: Item; who?: string }) {
  const s = useNamer()(it);
  if (who) return <span className="font-medium">{who}</span>;
  if (!it.task || !it.project) return <span className="font-medium">{s.name}</span>;
  return (
    <Button
      variant="link"
      className="text-muted-foreground h-auto min-w-0 justify-start truncate p-0 text-[12px] font-medium"
      onClick={() => openTaskModal(it.project!, it.task!)}
    >
      {s.name}
    </Button>
  );
}

/** What a teammate's agent wrote, every message whole and marked as theirs,
 *  and why the Overseer passed it on when it did. */
function Wrote({ c }: { c: Shown }) {
  return (
    <>
      <ul aria-label="What they wrote" className="mt-0.5 flex max-h-48 flex-col gap-1.5 overflow-auto">
        {c.messages.map((m, i) => (
          <li
            key={i}
            className="border-border-chip font-book border-l-2 pl-2 text-[12px] leading-snug whitespace-pre-wrap [overflow-wrap:anywhere]"
          >
            {m}
          </li>
        ))}
      </ul>
      {c.note && <p className="text-muted-foreground font-book text-[12px]">From the Overseer: {c.note}</p>}
    </>
  );
}

export function AskCard({
  it,
  who,
  className,
  pinned = false,
  stop,
}: {
  it: Item;
  /** Who asks, when it is not a task's (`The Overseer`). */
  who?: string;
  className?: string;
  /** Pinned above the composer: the strongest look. */
  pinned?: boolean;
  /** Stops what asks, at the card's top right. */
  stop?: ReactNode;
}) {
  const limit = useItemLimit(it);
  const usage = it.kind === 'usage-limit';
  const from = it.connection ?? null;
  const where = useNamer()(it).project;
  const v = askView({ ...it, limit });
  const { input, read, failed } = useGateInput(it);
  // A gate whose whole request could not be read is never allowed on its summary.
  const unread = read && failed;
  const details = askDetails(it, v, input);
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const card = useRef<HTMLDivElement>(null);
  const go = async (choice: string, body?: string) => {
    returnToMessageBox(card.current);
    setBusy(choice);
    setError(null);
    try {
      if (body !== undefined) await answer(it.item, choice, body);
      else await answer(it.item, choice);
      setDone(choice);
    } catch (e) {
      setError(String((e as { message?: string })?.message ?? e));
    } finally {
      setBusy(null);
    }
  };
  if (done) {
    return (
      <div className={cn('text-muted-foreground font-book flex items-center gap-1.5 text-[12px]', className)}>
        <CheckIcon className="size-3 shrink-0" />
        <span className="truncate">
          {Object.hasOwn(DONE, done) ? DONE[done] : askChoiceLabel(done)}: {v.title}
        </span>
      </div>
    );
  }
  const choices = askChoices(it.choices);
  const replies = choices.includes('reply');
  return (
    <div
      ref={card}
      data-slot="ask-card"
      role="group"
      aria-label={v.title}
      className={cn(
        'bg-state-waiting-tint rounded-card shadow-card flex flex-col gap-1.5 p-2.5',
        pinned && 'ring-state-waiting/60 ring-1',
        className
      )}
    >
      <div className="flex items-start gap-2">
        {usage ? (
          <HourglassIcon aria-hidden className="text-state-waiting mt-[2px] size-3.5 shrink-0" />
        ) : from ? (
          <UsersIcon aria-hidden className="text-state-waiting mt-[2px] size-3.5 shrink-0" />
        ) : (
          <ShieldQuestionIcon aria-hidden className="text-state-waiting mt-[2px] size-3.5 shrink-0" />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <p className="text-[13px] font-medium [overflow-wrap:anywhere]">{v.title}</p>
          {from && <Wrote c={from} />}
          {v.line && !from && (
            <p
              className={cn(
                'text-muted-foreground max-h-32 overflow-auto leading-snug whitespace-pre-wrap [overflow-wrap:anywhere]',
                v.code ? 'font-mono text-[11px]' : 'font-book text-[12px]'
              )}
            >
              {v.line}
            </p>
          )}
          <p className="text-muted-foreground font-book flex min-w-0 items-center gap-1 text-[12px]">
            {!usage && <span className="shrink-0">{from ? 'For' : 'Asked by'}</span>}
            <Who it={it} who={from ? undefined : (who ?? (isOverseerAction(it) ? 'The Overseer' : undefined))} />
            {from && where && <span className="shrink-0">in {where}</span>}
          </p>
        </div>
        {stop && <div className="flex shrink-0 items-center gap-1.5">{stop}</div>}
      </div>
      {replies ? (
        <form
          className="flex gap-1 pl-[22px]"
          onSubmit={(e) => {
            e.preventDefault();
            if (reply.trim() !== '') void go('reply', reply.trim());
          }}
        >
          <Input
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            placeholder="Your answer"
            aria-label={`Answer: ${v.title}`}
            className="h-6 flex-1 text-[12px]"
          />
          <Button type="submit" size="xs" disabled={busy !== null || reply.trim() === ''}>
            Reply
          </Button>
          {choices
            .filter((c) => c !== 'reply')
            .map((c) => (
              <Button key={c} type="button" size="xs" variant="secondary" disabled={busy !== null} onClick={() => void go(c)}>
                {askChoiceLabel(c)}
              </Button>
            ))}
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-1 pl-[22px]">
          {choices.map((c, i) => (
            <Button
              key={c}
              size="xs"
              variant={i === 0 ? 'default' : 'secondary'}
              // Nothing is allowed before the whole request is read.
              disabled={busy !== null || (c !== 'deny' && (!read || unread))}
              onClick={() => void go(c)}
            >
              {askChoiceLabel(c)}
            </Button>
          ))}
        </div>
      )}
      {unread && <p className="text-muted-foreground font-book pl-[22px] text-[12px]">Couldn't load the full request. Deny it, or try again later.</p>}
      {error && <p className="text-state-failed font-book pl-[22px] text-[12px]">Not answered: {error}</p>}
      {details && (
        // Keyed on what it shows, so the whole request arriving opens it afresh.
        <Collapsible key={`${input !== null}-${details.open}`} defaultOpen={details.open} className="pl-[22px]">
          <CollapsibleTrigger className="group text-muted-foreground hover:text-foreground flex items-center gap-1 text-[11px]">
            <ChevronRightIcon className="size-3 transition-transform group-data-panel-open:rotate-90" />
            Details
          </CollapsibleTrigger>
          <CollapsibleContent>
            <dl className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[11px]">
              {details.fields.map((f) => (
                <div key={f.key} className="contents">
                  <dt className="text-muted-foreground font-book">{f.key}</dt>
                  <dd className="max-h-40 overflow-auto font-mono whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {f.value}
                  </dd>
                </div>
              ))}
            </dl>
          </CollapsibleContent>
        </Collapsible>
      )}
      {!details && v.raw && (
        <Collapsible className="pl-[22px]">
          <CollapsibleTrigger className="group text-muted-foreground hover:text-foreground flex items-center gap-1 text-[11px]">
            <ChevronRightIcon className="size-3 transition-transform group-data-panel-open:rotate-90" />
            Details
          </CollapsibleTrigger>
          <CollapsibleContent>
            <pre className="text-muted-foreground mt-1 max-h-40 overflow-auto font-mono text-[11px] whitespace-pre-wrap [overflow-wrap:anywhere]">
              {v.raw}
            </pre>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
