// The frame's pieces that every panel uses: the 36px panel header (also the
// window's drag region), and columns that resize by dragging their edge and
// collapse. Sizes are the spacing scale in PORTING.md.
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';

import { PanelLeftIcon } from 'lucide-react';

import { onWindows } from '@/lib/platform';
import { cn } from '@/lib/utils';
import { useFrame } from '@/shell/frame';
import { NavArrows } from '@/shell/NavArrows';
import { TerminalToggle } from '@/shell/TerminalToggle';
import { IconButton } from '@/ui/ai/icon-button';

/** True inside a panel shown within another (Settings shows Customize's
 *  pages): its header keeps only its actions, as the host names the page. */
export const Embedded = createContext(false);
export const useEmbedded = () => useContext(Embedded);

/** A panel's top bar: title on the left, actions on the right, 36px, draggable.
 *  With `inset` (pass `useFrame().sidebarHidden`) it leaves room for the traffic
 *  lights and offers to show the sidebar again. */
export function PanelHeader({
  title,
  children,
  className,
  inset = false,
}: {
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
  inset?: boolean;
}) {
  const frame = useFrame();
  if (useEmbedded()) {
    return children ? (
      <div className={cn('flex h-8 shrink-0 items-center gap-1.5 px-2 text-[13px]', className)}>{children}</div>
    ) : null;
  }
  return (
    <header
      data-tauri-drag-region
      className={cn(
        'flex h-9 shrink-0 items-center gap-1.5 px-2 text-[13px] select-none',
        inset && !onWindows && 'pl-[72px]',
        className
      )}
    >
      {inset && (
        <IconButton label="Show the sidebar (⌘\)" data-bench="toggle-sidebar" onClick={frame.toggleSidebar}>
          <PanelLeftIcon />
        </IconButton>
      )}
      {inset && <NavArrows />}
      {inset && <TerminalToggle />}
      {title !== undefined && (
        <div data-tauri-drag-region className="min-w-0 truncate pl-1 font-medium">
          {title}
        </div>
      )}
      {children}
    </header>
  );
}

function stored(key: string, fallback: number) {
  try {
    const v = Number(localStorage.getItem(key));
    return Number.isFinite(v) && v > 0 ? v : fallback;
  } catch {
    return fallback;
  }
}

/** A width kept per viewer, changed by dragging an edge. */
export function useWidth(key: string, initial: number, min: number, max: number) {
  const [width, setWidth] = useState(() => Math.min(max, Math.max(min, stored(key, initial))));
  useEffect(() => {
    try {
      localStorage.setItem(key, String(width));
    } catch {}
  }, [key, width]);
  return [width, (w: number) => setWidth(Math.min(max, Math.max(min, w))), () => setWidth(initial)] as const;
}

/** A flag kept per viewer (a collapsed column). */
export function useFlag(key: string, initial = false) {
  const [on, setOn] = useState(() => {
    try {
      const v = localStorage.getItem(key);
      return v === null ? initial : v === '1';
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, on ? '1' : '0');
    } catch {}
  }, [key, on]);
  return [on, setOn] as const;
}

/** The 1px edge between columns; drag it to resize, double-click to reset. */
export function ResizeEdge({
  side,
  width,
  onWidth,
  onReset,
}: {
  /** Which edge of its column it sits on. */
  side: 'left' | 'right';
  width: number;
  onWidth: (w: number) => void;
  onReset: () => void;
}) {
  const start = useRef<{ x: number; w: number } | null>(null);
  const move = useCallback(
    (e: PointerEvent) => {
      if (!start.current) return;
      const dx = e.clientX - start.current.x;
      onWidth(start.current.w + (side === 'right' ? dx : -dx));
    },
    [onWidth, side]
  );
  const up = useCallback(() => {
    start.current = null;
    document.body.style.cursor = '';
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
  }, [move]);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      onDoubleClick={onReset}
      // A drag selects no text, and leaves the keyboard where it was.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        start.current = { x: e.clientX, w: width };
        document.body.style.cursor = 'col-resize';
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
      className={cn(
        'group absolute inset-y-0 z-20 w-2 cursor-col-resize',
        side === 'right' ? '-right-1' : '-left-1'
      )}
    >
      <div className="bg-border-subtle group-hover:bg-focus-ring/60 mx-auto h-full w-px transition-colors duration-100" />
    </div>
  );
}
