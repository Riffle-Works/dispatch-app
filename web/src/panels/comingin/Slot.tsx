// Coming in at the sidebar's top, above the pins: its row with the count of
// what waits on you, the oldest few under it (one line each; a task's opens
// the task, anything else opens here on it), and All for the whole page.
import { InboxIcon } from 'lucide-react';
import { useMemo } from 'react';

import { useNamer } from '@/components/attention';
import { whoAsks } from '@/components/connections';
import { type Item, useOverseer } from '@/core/store';
import { KIND_VERB } from '@/lib/names';
import { cn } from '@/lib/utils';
import { show } from '@/shell/nav';
import type { SlotProps } from '@/shell/registry';
import { openTaskModal } from '@/shell/task-modal';
import { SIDEBAR_ROW_ACTIVE_CLASS, SIDEBAR_ROW_CLASS, SIDEBAR_ROW_INACTIVE_CLASS } from '@/ui/ai/sidebar-nav';

import { iconOf, waiting } from './model';

/** How many waiting items show under the row. */
const FEW = 3;

function Row({ it, count }: { it: Item; count: number }) {
  const subject = useNamer()(it);
  const k = iconOf(it.kind);
  // A teammate's ask is named by who asks, not by your agent it is for.
  const name = it.connection ? whoAsks(it.connection) : subject.name;
  const verb = it.connection ? 'wants to reach one of your agents' : (KIND_VERB[it.kind] ?? it.kind);
  const task = subject.target?.view === 'task' ? subject.target.args : null;
  const open = () =>
    task && typeof task.project === 'string' && typeof task.id === 'string'
      ? openTaskModal(task.project, task.id)
      : show('comingin', { item: it.item });
  return (
    <button
      type="button"
      aria-label={`${name} ${verb}`}
      onClick={open}
      className={cn(SIDEBAR_ROW_CLASS, SIDEBAR_ROW_INACTIVE_CLASS, 'font-book pl-6')}
    >
      <k.icon aria-hidden className={k.tone} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      {count > 1 && <span className="text-muted-foreground shrink-0 text-[11px] tabular-nums">×{count}</span>}
    </button>
  );
}

export default function ComingInSlot({ active }: SlotProps) {
  const items = useOverseer().items;
  const rows = useMemo(() => waiting(items), [items]);
  const n = items.length;
  return (
    <div className="flex flex-col gap-px">
      <button
        type="button"
        aria-current={active ? 'page' : undefined}
        aria-label={n > 0 ? `Coming in (${n})` : 'Coming in'}
        onClick={() => show('comingin', {})}
        className={cn(SIDEBAR_ROW_CLASS, active ? SIDEBAR_ROW_ACTIVE_CLASS : SIDEBAR_ROW_INACTIVE_CLASS)}
      >
        <InboxIcon aria-hidden />
        <span className="min-w-0 flex-1 truncate">Coming in</span>
        {n > 0 && (
          <>
            <span aria-hidden className="bg-primary size-1.5 shrink-0 rounded-full" />
            <span className="text-muted-foreground font-book shrink-0 text-[11px] tabular-nums">{n}</span>
          </>
        )}
      </button>
      {rows.slice(0, FEW).map(({ row, count }) => (
        <Row key={row.item} it={row} count={count} />
      ))}
      {n > 0 && (
        <button
          type="button"
          onClick={() => show('comingin', {})}
          className={cn(SIDEBAR_ROW_CLASS, SIDEBAR_ROW_INACTIVE_CLASS, 'font-book pl-6')}
        >
          All
        </button>
      )}
    </div>
  );
}
