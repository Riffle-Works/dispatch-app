// The page's pieces, Linear's settings shape at our density: a section is a
// small muted heading over rows split by hairlines; a row is a label and a
// line about it on the left, its controls on the right. No boxes.
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/utils';

export function Section({
  id,
  title,
  aside,
  children,
}: {
  id: string;
  /** Leave out when the section is the whole page (the page names it). */
  title?: string;
  /** Beside the heading: a count, or what just happened (`useNote`). */
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={`settings-${id}`} data-section={id} className="scroll-mt-2">
      {(title || aside) && (
        <div className="flex h-7 items-center gap-2 px-2">
          {title && <h2 className="text-muted-foreground text-[11px] font-medium">{title}</h2>}
          <div className="min-w-0 flex-1 truncate text-right">{aside}</div>
        </div>
      )}
      <div className="divide-border-subtle border-border-subtle divide-y border-t">{children}</div>
    </section>
  );
}

export function Row({
  label,
  about,
  children,
  className,
}: {
  label: ReactNode;
  about?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div data-columns-row="setting" className={cn('flex min-h-11 items-center gap-4 px-2 py-2', className)}>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] font-medium">{label}</div>
        {about && (
          <div className="text-muted-foreground font-book mt-0.5 text-[12px] leading-[1.45]">{about}</div>
        )}
      </div>
      {children && <div className="flex shrink-0 items-center gap-1.5">{children}</div>}
    </div>
  );
}

export type Note = { text: string; tone: 'ok' | 'error' };

/** What a section last did, shown beside its heading for a few seconds (the
 *  GPUI mod's toasts). An error stays until the next thing happens. */
export function useNote() {
  const [note, setNote] = useState<Note | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const say = useCallback((text: string, tone: Note['tone'] = 'ok') => {
    clearTimeout(timer.current);
    setNote({ text, tone });
    if (tone === 'ok') timer.current = setTimeout(() => setNote(null), 4000);
  }, []);
  const view = note && (
    <span
      role="status"
      className={cn('font-book text-[11px]', note.tone === 'error' ? 'text-red' : 'text-green')}
    >
      {note.text}
    </span>
  );
  return [view, say] as const;
}

/** A refusal's words: the core's message and hint, without the JSON. */
export function why(e: unknown): string {
  if (typeof e === 'string') {
    try {
      const j = JSON.parse(e) as { message?: string; hint?: string; error?: { message?: string; hint?: string } };
      const m = j.error ?? j;
      if (m.message) return [m.message, m.hint].filter(Boolean).join(' ');
    } catch {}
    return e;
  }
  if (e instanceof Error) return e.message;
  return String(e);
}

/** `3m ago`, `2h ago`, `4d ago`. */
export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/** Runs `f` every `ms` while the panel is shown (a hidden panel's effects are
 *  cleaned up by `<Activity>`), and once at once. */
export function useEvery(ms: number | null, f: () => void) {
  const ref = useRef(f);
  ref.current = f;
  useEffect(() => {
    if (ms === null) return;
    ref.current();
    const t = setInterval(() => ref.current(), ms);
    return () => clearInterval(t);
  }, [ms]);
}
