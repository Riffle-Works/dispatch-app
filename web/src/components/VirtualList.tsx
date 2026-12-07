// A list of fixed-height rows that draws only what is on screen, for the side
// lists that can pass ~100 rows (threads, docs). The Board's virtualizer
// setup, without its rows: give it the items, each one's height, a key and
// how to draw it.
import { useVirtualizer } from '@tanstack/react-virtual';
import { type ReactNode, useRef } from 'react';

import { cn } from '@/lib/utils';

export function VirtualList<T>({
  items,
  size,
  itemKey,
  render,
  className,
  label,
}: {
  items: readonly T[];
  size: (item: T) => number;
  itemKey: (item: T) => string;
  render: (item: T) => ReactNode;
  className?: string;
  label?: string;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => size(items[i]),
    getItemKey: (i) => itemKey(items[i]),
    overscan: 8,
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
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: it.size,
              transform: `translateY(${it.start}px)`,
            }}
          >
            {render(items[it.index])}
          </div>
        ))}
      </div>
    </div>
  );
}
