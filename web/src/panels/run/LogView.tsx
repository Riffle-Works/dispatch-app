// The run's log, virtualized (a long run passes thousands of entries): the
// agent's words, its steps (each opens to its input and the error that
// answered it), your messages, and the run's own notes. It follows the end
// unless you scroll up; anything after the log (the changes) is `after`.
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDownIcon, ChevronRightIcon } from 'lucide-react';
import { memo, type ReactNode, useCallback, useLayoutEffect, useRef, useState } from 'react';

import { IdMarkdown, LinkedText } from '@/components/IdText';
import { cn } from '@/lib/utils';
import { ShimmerLabel } from '@/ui/ai/shimmer';
import { Button } from '@/ui/button';

import { clock, type Row } from './log';

const RowView = memo(function RowView({
  x,
  open,
  onToggle,
}: {
  x: Row;
  open: boolean;
  onToggle: (key: string) => void;
}) {
  switch (x.kind) {
    case 'phase':
      return (
        <div className="flex items-center gap-2 pt-4 pb-1">
          <span className="text-muted-foreground shrink-0 text-[11px] font-medium">{x.text}</span>
          <span className="bg-border-subtle h-px flex-1" />
        </div>
      );
    case 'say':
      return (
        <div title={clock(x.at)} className="py-1.5 [overflow-wrap:anywhere]">
          <IdMarkdown content={x.text} />
        </div>
      );
    case 'you':
      return (
        <div className="flex flex-col items-end gap-0.5 py-1.5">
          <div className="bg-surface-secondary rounded-card font-book max-w-[80%] px-3 py-1.5 text-[13px] whitespace-pre-wrap">
            <LinkedText text={x.text} />
          </div>
          <span className="text-muted-foreground font-book text-[11px] tabular-nums">
            {clock(x.at)} · {x.mark}
          </span>
        </div>
      );
    case 'step':
      return (
        <div>
          <button
            type="button"
            aria-expanded={open}
            onClick={() => onToggle(x.key)}
            className="hover:bg-surface-hover rounded-control -mx-2 flex h-7 w-[calc(100%+16px)] items-center gap-2 px-2 text-left text-[13px]"
          >
            <ChevronRightIcon
              className={cn('text-muted-foreground size-3 shrink-0 transition-transform duration-100', open && 'rotate-90')}
            />
            <span className="font-book min-w-0 flex-1 truncate text-(--text-secondary)">{x.text}</span>
            {x.failed && <span className="text-state-failed shrink-0 text-[11px] font-medium">Failed</span>}
            <span className="text-muted-foreground font-book shrink-0 text-[11px] tabular-nums">{clock(x.at)}</span>
          </button>
          {open && (
            <div className="bg-surface-inset border-border-subtle rounded-control mb-1.5 ml-5 flex flex-col gap-1 border-[0.5px] p-2 font-mono text-[12px] whitespace-pre-wrap [overflow-wrap:anywhere]">
              <span className="text-muted-foreground">Input</span>
              <span>{x.input}</span>
              {x.failed && (
                <>
                  <span className="text-muted-foreground pt-1">Output</span>
                  <span className="text-state-failed">{x.failed.text}</span>
                </>
              )}
            </div>
          )}
        </div>
      );
    case 'note':
      return (
        <div className="flex items-start gap-2 py-1 text-[12px]">
          <span className={cn('font-book w-16 shrink-0', x.tone ?? 'text-muted-foreground')}>{x.label}</span>
          <span className="font-book min-w-0 flex-1 text-(--text-secondary) [overflow-wrap:anywhere]">{x.text}</span>
          <span className="text-muted-foreground font-book shrink-0 text-[11px] tabular-nums">{clock(x.at)}</span>
        </div>
      );
    case 'working':
      return <ShimmerLabel className="py-2 text-[13px]">Working…</ShimmerLabel>;
  }
});

const estimate = (x: Row) => (x.kind === 'say' ? 64 : x.kind === 'you' ? 52 : x.kind === 'phase' ? 36 : 28);

export function LogView({ rows, after, empty }: { rows: Row[]; after?: ReactNode; empty: ReactNode }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [atEnd, setAtEnd] = useState(true);
  const toggle = useCallback(
    (key: string) =>
      setOpen((s) => {
        const next = new Set(s);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    []
  );
  const v = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => estimate(rows[i]),
    getItemKey: (i) => rows[i].key,
    overscan: 8,
  });
  const total = v.getTotalSize();

  // Stays on the newest line unless the person scrolled up to read.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && atEnd) el.scrollTop = el.scrollHeight;
  }, [rows.length, total, atEnd]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={scroller}
        role="log"
        aria-label="Run log"
        data-bench-scroll
        onScroll={(e) => {
          const el = e.currentTarget;
          setAtEnd(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
        }}
        className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto"
      >
        {rows.length === 0 ? (
          <div className="mx-auto w-full max-w-[720px] px-4 pt-3">{empty}</div>
        ) : (
          <div className="relative w-full" style={{ height: total }}>
            {v.getVirtualItems().map((item) => {
              const x = rows[item.index];
              return (
                <div
                  key={item.key}
                  data-index={item.index}
                  ref={v.measureElement}
                  className="absolute top-0 left-0 w-full"
                  style={{ transform: `translateY(${item.start}px)` }}
                >
                  <div className="mx-auto w-full max-w-[720px] px-4">
                    <RowView x={x} open={open.has(x.key)} onToggle={toggle} />
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {after && <div className="mx-auto w-full max-w-[720px] px-4 pb-4">{after}</div>}
      </div>
      {!atEnd && (
        <Button
          size="xs"
          variant="outline"
          className="bg-background absolute bottom-3 left-1/2 -translate-x-1/2 shadow-sm"
          onClick={() => setAtEnd(true)}
        >
          <ArrowDownIcon /> Latest
        </Button>
      )}
    </div>
  );
}
