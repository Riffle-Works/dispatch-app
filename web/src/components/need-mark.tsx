// The mark a task wears while it waits on you: its kind's icon and tone, as in
// Coming in, the kind, and what is asked. Shared by Tasks (rows and cards) and
// My week. A teammate's agent waiting on them is a quiet line with their name.
import { HourglassIcon } from 'lucide-react';
import { useMemo, useRef } from 'react';

import { type Run, useList, useOverseer, useRuns } from '@/core/store';
import { keepSame } from '@/lib/same';
import { cn } from '@/lib/utils';
import { iconOf } from '@/panels/comingin/model';

import { type Need, type NeedItem, needsYou, sameNeeds, type TheirSession, waitsOnThem } from './needs';

/** `next`, or the map before it when they say the same, so memo'd rows stay put. */
function useKept<V>(next: Map<string, V>): ReadonlyMap<string, V> {
  const kept = useRef<ReadonlyMap<string, V>>(next);
  if (kept.current !== next && !sameNeeds(kept.current, next)) kept.current = keepSame(kept.current, next);
  return kept.current;
}

/** The tasks that wait on the person here, by `project/task`: read it with `forTask`. */
export function useNeeds(): ReadonlyMap<string, Need> {
  const items = useOverseer().items as readonly NeedItem[];
  const runs: readonly Run[] = useRuns();
  return useKept(useMemo(() => needsYou(items, runs), [items, runs]));
}

/** The tasks a teammate's agent waits on them for, by task id: who. */
export function useTheirWaits(): ReadonlyMap<string, string> {
  const theirs = useList<TheirSession>('teammates');
  return useKept(useMemo(() => waitsOnThem(theirs), [theirs]));
}

export function NeedMark({
  need: n,
  waited,
  detail = true,
  className,
}: {
  need: Need;
  /** How long it has waited, in one short word. */
  waited?: string;
  /** False shows only the kind, where a row has little room. */
  detail?: boolean;
  className?: string;
}) {
  const k = iconOf(n.kind);
  const more = n.more > 0 ? `, and ${n.more} more` : '';
  const says = `Waiting on you${waited ? ` for ${waited}` : ''}: ${n.label}${n.detail ? `, ${n.detail}` : ''}${more}`;
  return (
    <span data-slot="need-mark" title={says} className={cn('flex min-w-0 items-center gap-1.5 text-[12px]', className)}>
      <span className="sr-only">{says}</span>
      <span aria-hidden className="contents">
        <k.icon className={cn('size-3.5 shrink-0', k.tone)} />
        <span className={cn('shrink-0 font-medium', k.tone)}>{n.label}</span>
        {detail && n.detail && <span data-slot="need-more" className="text-muted-foreground font-book min-w-0 truncate">{n.detail}</span>}
        {n.more > 0 && <span className="text-muted-foreground font-book shrink-0 tabular-nums">+{n.more}</span>}
        {waited && <span data-slot="need-more" className="text-muted-foreground font-book shrink-0 tabular-nums">{waited}</span>}
      </span>
    </span>
  );
}

/** A teammate's agent waits on them, not on you. */
export function TheirMark({ who }: { who: string }) {
  return (
    <span className="text-muted-foreground font-book flex min-w-0 items-center gap-1.5 text-[12px]">
      <HourglassIcon aria-hidden className="size-3 shrink-0" />
      <span className="max-w-40 truncate">Waiting on {who}</span>
    </span>
  );
}
