// Coaching for macOS's notification prompt: the window dims, and a lit hole
// sits where the prompt appears (the screen's top right), with "Click Options,
// then Allow" under it. When the window does not reach that corner, the hole
// takes the window's nearest corner and the words say where to look.
import { useEffect, useState } from 'react';

import { Button } from '@/ui/button';
import { Kbd } from '@/ui/kbd';

import { bannerOnScreen, spotlight } from './model';

function measure() {
  const s = window.screen as Screen & { availTop?: number };
  const menuBar = s.availTop && s.availTop > 0 ? s.availTop : 24;
  return spotlight(bannerOnScreen(s.width, menuBar), {
    x: window.screenX,
    y: window.screenY,
    width: window.innerWidth,
    height: window.innerHeight,
  });
}

export function Spotlight({ onClose }: { onClose: (allowed: boolean) => void }) {
  const [at, setAt] = useState(measure);
  useEffect(() => {
    const again = () => setAt(measure());
    window.addEventListener('resize', again);
    const t = setInterval(again, 500); // moving the window fires no event
    return () => {
      window.removeEventListener('resize', again);
      clearInterval(t);
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const w = at.inside ? 360 : 96;
  const h = at.inside ? 80 : 96;
  const captionW = 300;
  return (
    <div className="animate-in fade-in fixed inset-0 z-[60] duration-300" role="dialog" aria-label="Allow notifications">
      {/* The hole: its huge shadow is the dim around it. */}
      <div
        className="pointer-events-none absolute transition-all duration-300"
        style={{
          left: at.x - w / 2,
          top: at.y - h / 2,
          width: w,
          height: h,
          borderRadius: at.inside ? 18 : 48,
          boxShadow: '0 0 0 9999px rgba(8, 10, 16, 0.62)',
        }}
      >
        <div
          className="ring-primary absolute inset-0 animate-pulse ring-2"
          style={{ borderRadius: 'inherit' }}
        />
      </div>
      <div
        className="bg-popover text-popover-foreground shadow-overlay absolute rounded-[10px] p-4"
        style={{
          width: captionW,
          top: at.y + h / 2 + 14,
          left: Math.max(16, Math.min(at.x - captionW / 2, window.innerWidth - captionW - 16)),
        }}
      >
        <div className="flex items-center gap-1.5 text-[14px] font-semibold">
          Click <Kbd className="h-6 px-2 text-[12px]">Options</Kbd> → <Kbd className="h-6 px-2 text-[12px]">Allow</Kbd>
        </div>
        <p className="text-muted-foreground font-book mt-1.5 text-[12px] leading-[1.45]">
          {at.inside
            ? 'macOS asks here, in the notification Dispatch just sent.'
            : 'macOS asks at the top right of your screen, in the notification Dispatch just sent.'}{' '}
          No prompt? Allow Dispatch in System Settings › Notifications.
        </p>
        <div className="mt-3 flex justify-end gap-1.5">
          <Button size="sm" variant="ghost" onClick={() => onClose(false)}>
            Not now
          </Button>
          <Button size="sm" onClick={() => onClose(true)}>
            I allowed it
          </Button>
        </div>
      </div>
    </div>
  );
}
