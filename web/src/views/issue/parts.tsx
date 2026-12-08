// Small pieces the issue page's sections share: a collapsible section
// heading, a progress ring, a person's name and time, and `useRun`, which
// runs a write and reports a failure in the page's error bar.
import { ChevronRightIcon } from 'lucide-react';
import { createContext, type ReactNode, useCallback, useContext, useState } from 'react';

import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/ui/collapsible';

/** Where a failed write says so. */
export const FailContext = createContext<(message: string) => void>(() => {});

/** Runs a write; a failure lands in the page's error bar, prefixed with `what`. */
export function useRun() {
  const fail = useContext(FailContext);
  return useCallback(
    async (what: string, p: Promise<unknown> | (() => Promise<unknown>)) => {
      try {
        await (typeof p === 'function' ? p() : p);
        return true;
      } catch (e) {
        fail(`${what}: ${e instanceof Error ? e.message : String(e)}`);
        return false;
      }
    },
    [fail]
  );
}

/** A Linear-style section: a quiet heading that folds it, a count, and actions on the right. */
export function Section({
  title,
  count,
  actions,
  children,
  defaultOpen = true,
  className,
}: {
  title: string;
  count?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={cn('mt-5 flex flex-col', className)}>
      <div className="flex h-7 items-center gap-1">
        <CollapsibleTrigger
          render={
            <Button
              variant="ghost"
              size="xs"
              className="text-muted-foreground hover:text-foreground -ml-1.5 gap-1 px-1.5 text-[12px] font-medium"
            />
          }
        >
          <ChevronRightIcon className={cn('size-3 transition-transform', open && 'rotate-90')} />
          {title}
          {count !== undefined && <span className="font-book ml-0.5 tabular-nums">{count}</span>}
        </CollapsibleTrigger>
        <div className="flex-1" />
        {actions}
      </div>
      <CollapsibleContent>{children}</CollapsibleContent>
    </Collapsible>
  );
}

/** Linear's sub-issue ring: done of total, as a filled arc. */
export function ProgressRing({ done, total, className }: { done: number; total: number; className?: string }) {
  const r = 5;
  const c = 2 * Math.PI * r;
  const f = total ? done / total : 0;
  return (
    <svg viewBox="0 0 14 14" className={cn('size-3.5 -rotate-90', className)} aria-hidden>
      <circle cx="7" cy="7" r={r} fill="none" stroke="currentColor" strokeOpacity={0.25} strokeWidth={2} />
      <circle
        cx="7"
        cy="7"
        r={r}
        fill="none"
        stroke={f >= 1 ? 'var(--state-done, var(--primary))' : 'var(--primary)'}
        strokeWidth={2}
        strokeDasharray={`${c * f} ${c}`}
        strokeLinecap="round"
      />
    </svg>
  );
}

/** `human:wyat` → `wyat`. */
export const who = (actor?: string | null) => (actor ?? '').replace(/^(human|agent):/, '') || 'Someone';

/** A short time ago: `just now`, `4m ago`, `3h ago`, `Dec 2`. */
export function ago(ms?: number | null, now = Date.now()) {
  if (!ms || !Number.isFinite(ms)) return '';
  const m = Math.round((now - ms) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  if (m < 7 * 1440) return `${Math.round(m / 1440)}d ago`;
  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const when = (ms?: number | null) => (ms ? new Date(ms).toLocaleString() : '');

/** A quiet time stamp with the full date on hover. */
export function Ago({ ms }: { ms?: number | null }) {
  return (
    <time title={when(ms)} className="text-muted-foreground font-book tabular-nums">
      {ago(ms)}
    </time>
  );
}
