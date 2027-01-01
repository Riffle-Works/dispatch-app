// What waits on you about a run besides an ask (AskCard has those): its kind,
// what happened in a line, and its answers as buttons. Shared by the run page
// and the task detail.
import { LinkedText } from '@/components/IdText';
import { type ReactNode, useRef } from 'react';

import { Refused, Undoable, useAnswer } from '@/components/attention';
import { returnToMessageBox } from '@/components/message-box';
import type { Item } from '@/core/store';
import { answerLabel, KIND_LABEL, plainTodo } from '@/lib/names';
import { cn } from '@/lib/utils';
import { iconOf } from '@/panels/comingin/model';
import { Button } from '@/ui/button';

export function WaitingCard({
  it,
  why,
  onReply,
  actions,
  className,
}: {
  it: Item;
  /** Why it stopped, under what happened. */
  why?: string | null;
  /** Takes a reply's words elsewhere (the run page's composer). */
  onReply?: (it: Item) => void;
  /** More buttons, after the answers. */
  actions?: ReactNode;
  className?: string;
}) {
  const { busy, done, held, refused, go, undo } = useAnswer(it);
  const card = useRef<HTMLDivElement>(null);
  const k = iconOf(it.kind);
  return (
    <div ref={card} role="group" aria-label={KIND_LABEL[it.kind] ?? 'Needs you'} className={cn('flex flex-col gap-1.5 py-1.5', className)}>
      <div className={cn('flex items-center gap-1.5 text-[11px] font-medium', k.tone)}>
        <k.icon aria-hidden className="size-3" />
        {KIND_LABEL[it.kind] ?? 'Needs you'}
      </div>
      <p className="font-book text-[13px] leading-snug [overflow-wrap:anywhere]">{it.kind === 'question' && it.asked ? <LinkedText text={it.asked.text} /> : (it.asked?.text ?? plainTodo(it.todo, it.names))}</p>
      {why && <p className="text-muted-foreground font-book text-[12px] leading-snug [overflow-wrap:anywhere]">{why}</p>}
      {held ? (
        <Undoable onUndo={undo} />
      ) : (
        <div className="flex flex-wrap gap-1">
          {it.choices
            .filter((c) => c !== 'reply' || onReply)
            .map((c, i) => (
              <Button
                key={c}
                size="xs"
                variant={i === 0 ? 'default' : 'ghost'}
                // Answered, it waits for the core to take it off the list.
                disabled={busy !== null || done !== null}
                onClick={() => {
                  if (c === 'reply') return onReply?.(it);
                  returnToMessageBox(card.current);
                  void go(c);
                }}
              >
                {answerLabel(it.kind, c)}
              </Button>
            ))}
          {actions}
        </div>
      )}
      {!held && <Refused why={refused} project={it.project} />}
    </div>
  );
}
