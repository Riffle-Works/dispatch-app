// The run's changes, file by file, each opening to its hunks (its own chunk,
// loaded when a run has ended). A short diff opens by itself; a click flips a
// file from how it started, as the GPUI mod does.
import { ChevronRightIcon } from 'lucide-react';
import { memo, useState } from 'react';

import { cn } from '@/lib/utils';

import type { DiffFile, DiffRead } from './data';

const Hunks = memo(function Hunks({ file }: { file: DiffFile }) {
  if (file.binary)
    return <p className="text-muted-foreground font-book mb-2 ml-5 text-[12px]">A binary file; no lines to show.</p>;
  return (
    <div className="bg-surface-inset border-border-subtle rounded-control mb-2 ml-5 overflow-x-auto border-[0.5px] py-1 font-mono text-[12px] leading-[18px]">
      {file.hunks.map((h, i) => (
        <div key={i}>
          <div className="text-muted-foreground px-2 pt-1">{h.header ?? ''}</div>
          {(h.lines ?? []).map((l, j) => {
            const add = l.kind === 'add';
            const del = l.kind === 'remove';
            return (
              <div
                key={j}
                className={cn(
                  'px-2 whitespace-pre',
                  add && 'bg-(--green-bg) text-(--green)',
                  del && 'bg-(--red-bg) text-(--red)',
                  !add && !del && 'text-(--text-secondary)'
                )}
              >
                {add ? '+' : del ? '−' : ' '} {l.text ?? ''}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
});

export default function Diff({ diff }: { diff: DiffRead | null }) {
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(() => new Set());
  const files = diff?.files ?? [];
  const added = files.reduce((n, f) => n + f.additions, 0);
  const removed = files.reduce((n, f) => n + f.deletions, 0);
  const short = added + removed <= 60;
  const said =
    !diff || (diff.state === 'reading' && files.length === 0)
      ? 'Reading the changes…'
      : diff.state === 'error'
        ? `The changes could not be read: ${diff.error}`
        : files.length === 0
          ? 'This run changed no files.'
          : diff.state === 'ready' && diff.truncated
            ? 'The diff is long; only its start is shown.'
            : null;
  return (
    <section aria-label="Changes" className="mt-5 flex flex-col">
      <h3 className="text-muted-foreground flex h-7 items-center gap-1.5 text-[11px] font-medium">
        Changes
        {files.length > 0 && (
          <span className="font-book flex gap-1.5 tabular-nums">
            <span>
              {files.length} file{files.length === 1 ? '' : 's'}
            </span>
            <span className="text-(--green)">+{added}</span>
            <span className="text-(--red)">−{removed}</span>
          </span>
        )}
      </h3>
      {said && <p className="text-muted-foreground font-book py-1 text-[12px]">{said}</p>}
      {files.map((f) => {
        const open = flipped.has(f.path) !== short;
        return (
          <div key={f.path}>
            <button
              type="button"
              aria-expanded={open}
              onClick={() =>
                setFlipped((s) => {
                  const next = new Set(s);
                  if (!next.delete(f.path)) next.add(f.path);
                  return next;
                })
              }
              className="hover:bg-surface-hover rounded-control -mx-2 flex h-7 w-[calc(100%+16px)] items-center gap-2 px-2 text-left"
            >
              <ChevronRightIcon
                className={cn('text-muted-foreground size-3 shrink-0 transition-transform duration-100', open && 'rotate-90')}
              />
              <span className="min-w-0 flex-1 truncate font-mono text-[12px]">{f.path}</span>
              {f.status !== 'modified' && (
                <span className="text-muted-foreground font-book shrink-0 text-[11px]">
                  {f.oldPath ? `${f.status} from ${f.oldPath}` : f.status}
                </span>
              )}
              <span className="font-book shrink-0 text-[11px] text-(--green) tabular-nums">+{f.additions}</span>
              <span className="font-book shrink-0 text-[11px] text-(--red) tabular-nums">−{f.deletions}</span>
            </button>
            {open && <Hunks file={f} />}
          </div>
        );
      })}
    </section>
  );
}
