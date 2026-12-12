// The spotlight coach's own window (`src-tauri/src/coach.rs`): clear,
// always on top and click-through, over the whole screen. It dims all but
// one place, macOS's notification prompt or the System Settings window, and
// says what to click there. It has no buttons: the setup page in the main
// window reads the permission and closes it once it is on.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ArrowRightIcon } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';

import { Kbd } from '@/ui/kbd';
import { Spinner } from '@/ui/spinner';

import type { CoachSpec } from './model';

type Frame = {
  x: number;
  y: number;
  width: number;
  height: number;
  screen: { width: number; height: number };
};

const CAPTION_W = 320;
const PAD = 10;

/** Where the caption goes: below a banner; beside a window when there is
 *  room, else under it, else inside its bottom edge. */
export function captionAt(
  f: Frame,
  target: CoachSpec['target']
): { left: number; top: number; arrow: 'up' | 'left' | 'right' | 'none' } {
  const W = f.screen.width;
  const H = f.screen.height;
  const clampX = (x: number) => Math.max(16, Math.min(x, W - CAPTION_W - 16));
  const below = f.y + f.height + 18;
  if (target === 'banner' || H - below > 230) {
    return { left: clampX(f.x + f.width / 2 - CAPTION_W / 2), top: below, arrow: 'up' };
  }
  const room = { left: f.x - 24, right: W - (f.x + f.width) - 24 };
  if (Math.max(room.left, room.right) >= CAPTION_W) {
    const right = room.right >= room.left;
    return {
      left: right ? f.x + f.width + 24 : f.x - 24 - CAPTION_W,
      top: Math.max(16, Math.min(f.y + 80, H - 200)),
      arrow: right ? 'left' : 'right',
    };
  }
  return { left: clampX(f.x + 24), top: Math.max(16, f.y + f.height - 190), arrow: 'none' };
}

export default function Coach() {
  const [spec, setSpec] = useState<CoachSpec | null>(null);
  const [frame, setFrame] = useState<Frame | null>(null);

  useEffect(() => {
    // The window is see-through: no page colour behind the dim.
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    void invoke<CoachSpec | null>('coach_spec').then((s) => s && setSpec(s));
    const off = listen<CoachSpec | null>('coach://spec', (e) => setSpec(e.payload));
    return () => void off.then((f) => f());
  }, []);

  // Windows move and System Settings opens late: ask where the hole goes.
  useEffect(() => {
    if (!spec) return;
    let live = true;
    const ask = () =>
      void invoke<Frame | null>('coach_frame', { target: spec.target })
        .then((f) => live && setFrame(f))
        .catch(() => {});
    ask();
    const t = setInterval(ask, 300);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [spec]);

  if (!spec) return null;
  return <Spot spec={spec} frame={frame} />;
}

/** The dim, the hole and the caption, for a spec and where its target is
 *  (or `null` while System Settings is still opening). */
export function Spot({ spec, frame }: { spec: CoachSpec; frame: Frame | null }) {
  const radius = spec.target === 'banner' ? 18 : 12;
  const at = frame && captionAt(frame, spec.target);
  return (
    <div className="animate-in fade-in fixed inset-0 duration-300 select-none" aria-live="polite">
      {frame ? (
        <div
          className="pointer-events-none absolute transition-all duration-300"
          style={{
            left: frame.x - PAD,
            top: frame.y - PAD,
            width: frame.width + PAD * 2,
            height: frame.height + PAD * 2,
            borderRadius: radius + PAD,
            boxShadow: '0 0 0 9999px rgba(8, 10, 16, 0.55)',
          }}
        >
          <div
            className="ring-primary absolute inset-0 animate-pulse ring-[3px]"
            style={{ borderRadius: 'inherit' }}
          />
        </div>
      ) : (
        <div className="absolute inset-0 bg-[rgba(8,10,16,0.55)]" />
      )}
      <div
        className="bg-popover text-popover-foreground shadow-overlay absolute rounded-[12px] p-4 transition-all duration-300"
        style={
          at
            ? { width: CAPTION_W, left: at.left, top: at.top }
            : { width: CAPTION_W, left: `calc(50% - ${CAPTION_W / 2}px)`, top: '40%' }
        }
      >
        {at?.arrow === 'up' && (
          <div className="bg-popover absolute -top-1.5 left-1/2 size-3 -translate-x-1/2 rotate-45 rounded-[2px]" />
        )}
        {at?.arrow === 'left' && (
          <div className="bg-popover absolute top-6 -left-1.5 size-3 rotate-45 rounded-[2px]" />
        )}
        {at?.arrow === 'right' && (
          <div className="bg-popover absolute top-6 -right-1.5 size-3 rotate-45 rounded-[2px]" />
        )}
        <div className="text-muted-foreground text-[11px] font-medium tracking-[0.02em] uppercase">
          {spec.kind === 'notifications' ? 'Notifications' : 'Full Disk Access'}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[15px] font-semibold">
          Click
          {spec.clicks.map((c, i) => (
            <Fragment key={c}>
              {i > 0 && <ArrowRightIcon className="text-muted-foreground size-3.5" />}
              <Kbd className="h-6 px-2 text-[12.5px]">{c}</Kbd>
            </Fragment>
          ))}
        </div>
        {(spec.detail || !(frame || spec.target === 'banner')) && (
          <p className="text-muted-foreground font-book mt-2 text-[12px]">
            {frame || spec.target === 'banner' ? spec.detail : 'Opening System Settings…'}
          </p>
        )}
        <div className="text-muted-foreground font-book mt-3 flex items-center gap-1.5 text-[11.5px]">
          <Spinner className="size-3" />
          Moves on by itself
        </div>
      </div>
    </div>
  );
}
