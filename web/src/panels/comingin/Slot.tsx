// Coming in at the sidebar's top, above the pins: its row with the count of
// what waits on you. The one place that counts it.
import { InboxIcon } from 'lucide-react';

import { useOverseer } from '@/core/store';
import { cn } from '@/lib/utils';
import { show } from '@/shell/nav';
import type { SlotProps } from '@/shell/registry';
import { SIDEBAR_ROW_ACTIVE_CLASS, SIDEBAR_ROW_CLASS, SIDEBAR_ROW_INACTIVE_CLASS } from '@/ui/ai/sidebar-nav';

export default function ComingInSlot({ active }: SlotProps) {
  const n = useOverseer().items.length;
  return (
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
        <span className="bg-state-waiting min-w-[18px] shrink-0 rounded-full px-1 text-center text-[11px] leading-[18px] font-semibold text-(--on-state-waiting) tabular-nums">
          {n}
        </span>
      )}
    </button>
  );
}
