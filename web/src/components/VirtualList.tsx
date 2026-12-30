// A list of rows that draws only what is on screen, for the side
// lists that can pass ~100 rows (threads, docs). The Board's virtualizer
// setup, without its rows: give it the items, each one's height (a guess when
// `measured`), a key and how to draw it.
import { defaultRangeExtractor, type Range, useVirtualizer } from '@tanstack/react-virtual';
import { type ReactNode, useRef, useState } from 'react';

import { cn } from '@/lib/utils';
import { withTabStops } from '@/lib/window';

export function VirtualList<T>({
  items,
  size,
  itemKey,
  render,
  className,
  label,
  tabStops = false,
  measured = false,
}: {
  items: readonly T[];
  size: (item: T) => number;
  itemKey: (item: T) => string;
  render: (item: T, index: number) => ReactNode;
  className?: string;
  label?: string;
  /** For rows that are tab stops: the one last focused and those Tab goes to next stay drawn, so
   * Tab misses none and scrolling never drops the focus or an open menu. */
  tabStops?: boolean;
  /** For rows whose words wrap: each takes the height it draws at. */
  measured?: boolean;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  // State, not a ref: the next Tab may come before the scroll this one caused is drawn.
  const [focused, setFocused] = useState<string | null>(null);
  const drawn = (range: Range) => {
    const rows = defaultRangeExtractor(range);
    if (!tabStops) return rows;
    const at = focused === null ? -1 : items.findIndex((i) => itemKey(i) === focused);
    return withTabStops(rows, at, range.count);
  };
  const v = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => size(items[i]),
    getItemKey: (i) => itemKey(items[i]),
    overscan: 8,
    rangeExtractor: drawn,
    useFlushSync: false,
  });
  return (
    <div
      ref={scroller}
      data-bench-scroll
      role="list"
      aria-label={label}
      className={cn('min-h-0 flex-1 overflow-y-auto [contain:strict]', className)}
    >
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((it) => (
          <div
            key={it.key}
            ref={measured ? v.measureElement : undefined}
            data-index={it.index}
            onFocus={tabStops ? () => setFocused(String(it.key)) : undefined}
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: measured ? undefined : it.size,
              transform: `translateY(${it.start}px)`,
            }}
          >
            {render(items[it.index], it.index)}
          </div>
        ))}
      </div>
    </div>
  );
}
