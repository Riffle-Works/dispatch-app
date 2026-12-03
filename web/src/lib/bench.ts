// `DISPATCH_WEB_BENCH=scroll-list|scroll-columns`: scrolls the board through
// its 1,000 tasks at a steady 60 px per frame, down and back, timing every
// frame with requestAnimationFrame, then reports and quits (the same input for
// any build, so the numbers compare).
import { invoke } from '@tauri-apps/api/core';

const pct = (xs: number[], p: number) => xs[Math.min(xs.length - 1, Math.floor((xs.length * p) / 100))];

export async function runScrollBench(mode: string) {
  const el = await waitFor(() => document.querySelector<HTMLElement>('[data-bench-scroll]'));
  await waitFor(() => (el.scrollHeight > 10000 ? el : null));
  await new Promise((r) => setTimeout(r, 2500));
  const deltas: number[] = [];
  let last = performance.now();
  const max = el.scrollHeight - el.clientHeight;
  let dir = 1;
  let frames = 0;
  const startMem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
  await new Promise<void>((done) => {
    const step = (now: number) => {
      deltas.push(now - last);
      last = now;
      el.scrollTop += 60 * dir;
      if (el.scrollTop >= max - 1) dir = -1;
      frames++;
      if (frames < 600 && !(dir === -1 && el.scrollTop <= 0)) requestAnimationFrame(step);
      else done();
    };
    requestAnimationFrame(step);
  });
  deltas.shift();
  const sorted = [...deltas].sort((a, b) => a - b);
  const total = deltas.reduce((a, b) => a + b, 0);
  const report = {
    mode,
    rows: document.querySelectorAll('[data-slot="list-row"],[role="listitem"]').length,
    scrollHeight: el.scrollHeight,
    frames: deltas.length,
    fps: +(deltas.length / (total / 1000)).toFixed(1),
    p50: +pct(sorted, 50).toFixed(1),
    p95: +pct(sorted, 95).toFixed(1),
    p99: +pct(sorted, 99).toFixed(1),
    max: +sorted[sorted.length - 1].toFixed(1),
    over20ms: deltas.filter((d) => d > 20).length,
    startMem,
  };
  await invoke('bench_report', { report });
}

function waitFor<T>(f: () => T | null): Promise<T> {
  return new Promise((resolve) => {
    const tick = () => {
      const v = f();
      if (v) resolve(v);
      else setTimeout(tick, 100);
    };
    tick();
  });
}
