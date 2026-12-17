// Out of usage: Try again, which resumes the same agent session where it
// stopped (`run.retry`, `overseer.retry`), and when an item's limit resets.
// Needs you's ask card says it (`AskCard`); this is for a run left stopped.
import { type MouseEvent, useState } from 'react';

import { call, type Item, useOverseer, useRuns } from '@/core/store';
import { cn } from '@/lib/utils';
import type { Limit } from '@/lib/usage';
import { Button } from '@/ui/button';

type Target = { run: string } | { conversation: string };

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Try again: resumes the run or the Overseer's conversation. Its refusal shows beside it. */
export function TryAgain({ target, className }: { target: Target; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async (e: MouseEvent) => {
    // A row's button: the row itself opens something else.
    e.stopPropagation();
    setBusy(true);
    setError(null);
    try {
      if ('run' in target) await call('run.retry', { run: target.run });
      else await call('overseer.retry', { conversation: target.conversation });
    } catch (err) {
      setError(why(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <span className={cn('flex min-w-0 items-center gap-1.5', className)}>
      {error && (
        <span role="alert" className="text-red font-book min-w-0 truncate text-[11px]">
          {error}
        </span>
      )}
      <Button size="xs" variant="secondary" disabled={busy} onClick={(e) => void go(e)} className="shrink-0">
        Try again
      </Button>
    </span>
  );
}

/** When a `usage-limit` item's limit resets: from its run, or the Overseer's conversation. */
export function useItemLimit(it: Pick<Item, 'kind' | 'item' | 'run'>): Limit | null {
  const runs = useRuns();
  const conversation = useOverseer().conversation;
  if (it.kind !== 'usage-limit') return null;
  if (it.run) return runs.find((r) => r.id === it.run)?.failure ?? null;
  return conversation?.id === it.item ? (conversation.outOfUsage ?? null) : null;
}
