// The Simulator pane's arithmetic: where a click on the shown frame lands on
// the device, in points. Pure, so `sim.test.mjs` runs on Node.

export type Box = { left: number; top: number; width: number; height: number };

/**
 * A click at (x, y) in the page, on an image drawn `object-contain` in `box`,
 * whose frame is `width`×`height` pixels at `scale` pixels per point: the
 * device point it lands on, or null when it falls in the letterbox.
 */
export function pointFor(
  x: number,
  y: number,
  box: Box,
  frame: { width: number; height: number; scale: number }
): { x: number; y: number } | null {
  if (frame.width <= 0 || frame.height <= 0 || frame.scale <= 0 || box.width <= 0 || box.height <= 0) return null;
  const fit = Math.min(box.width / frame.width, box.height / frame.height);
  const drawnW = frame.width * fit;
  const drawnH = frame.height * fit;
  const left = box.left + (box.width - drawnW) / 2;
  const top = box.top + (box.height - drawnH) / 2;
  const px = (x - left) / fit;
  const py = (y - top) / fit;
  // Half a pixel of slack for rounding at the edges.
  if (px < -0.5 || py < -0.5 || px > frame.width + 0.5 || py > frame.height + 0.5) return null;
  const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
  return {
    x: Math.round(clamp(px, frame.width) / frame.scale),
    y: Math.round(clamp(py, frame.height) / frame.scale),
  };
}
