// Back and forward, top-left beside the sidebar toggle. ⌘[ / ⌘] (Shell's keys),
// the mouse's back and forward buttons and a two-finger swipe do the same.
import { ArrowLeftIcon, ArrowRightIcon } from 'lucide-react';
import { useEffect } from 'react';

import { goBack, goForward, useHistory } from '@/shell/nav';
import { IconButton } from '@/ui/ai/icon-button';

export function NavArrows() {
  const can = useHistory();
  return (
    <>
      <IconButton label="Back (⌘[)" disabled={!can.back} onClick={goBack}>
        <ArrowLeftIcon />
      </IconButton>
      <IconButton label="Forward (⌘])" disabled={!can.forward} onClick={goForward}>
        <ArrowRightIcon />
      </IconButton>
    </>
  );
}

// A sideways swipe this far (px of wheel delta) goes back or forward.
const SWIPE = 120;
// A gap this long (ms) between wheel events ends a swipe, momentum included.
const GESTURE_GAP = 250;

/** Whether something under the pointer would scroll sideways instead. */
function scrollsSideways(from: EventTarget | null, dx: number) {
  for (let el = from instanceof Element ? from : null; el; el = el.parentElement) {
    if (el.scrollWidth <= el.clientWidth) continue;
    const overflow = getComputedStyle(el).overflowX;
    if (overflow !== 'auto' && overflow !== 'scroll') continue;
    if (dx < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true;
  }
  return false;
}

/** The mouse's back/forward buttons and a two-finger swipe (wheel deltas
 *  sideways, where nothing scrolls that way) move through history. */
export function useHistoryGestures() {
  useEffect(() => {
    const onMouse = (e: MouseEvent) => {
      if (e.button === 3) goBack();
      else if (e.button === 4) goForward();
      else return;
      e.preventDefault();
    };
    let sum = 0;
    let last = 0;
    let done = false;
    const onWheel = (e: WheelEvent) => {
      if (e.timeStamp - last > GESTURE_GAP) {
        sum = 0;
        done = false;
      }
      last = e.timeStamp;
      if (done || e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      if (scrollsSideways(e.target, e.deltaX)) {
        done = true;
        return;
      }
      sum += e.deltaX;
      if (Math.abs(sum) < SWIPE) return;
      done = true;
      // Fingers moving right scroll content left (negative deltaX): back, as in Safari.
      if (sum < 0) goBack();
      else goForward();
    };
    window.addEventListener('mouseup', onMouse);
    window.addEventListener('wheel', onWheel, { passive: true });
    return () => {
      window.removeEventListener('mouseup', onMouse);
      window.removeEventListener('wheel', onWheel);
    };
  }, []);
}
