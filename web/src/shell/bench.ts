// Measuring the budgets (PORTING.md): `DISPATCH_BENCH=<name>` runs one of
// these after the window is interactive, prints a JSON line and quits.
//
//   scroll-list, scroll-columns   the 1,000-task board, 60 px a frame, down and back
//   interact                      clicks and keys through the app, 10 rounds:
//                                 `work` is the click's handlers, React's render
//                                 and the layout (budget: under 16 ms),
//                                 `frame` is click to the next frame
import { invoke } from '@tauri-apps/api/core';

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return +s[Math.min(s.length - 1, Math.floor((s.length * p) / 100))].toFixed(1);
};
const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function waitFor<T>(f: () => T | null | undefined, timeout = 30000): Promise<T> {
  const t0 = performance.now();
  return new Promise((resolve, reject) => {
    const tick = () => {
      const v = f();
      if (v) resolve(v);
      else if (performance.now() - t0 > timeout) reject(new Error('timed out waiting'));
      else setTimeout(tick, 16);
    };
    tick();
  });
}
const q = <T extends Element = HTMLElement>(sel: string) => document.querySelector<T>(sel);

export async function runBench(name: string) {
  let report: Record<string, unknown>;
  try {
    report = name === 'interact' ? await interact() : await scroll(name);
  } catch (e) {
    report = { error: String(e), at: step };
  }
  await invoke('bench_report', { report: { bench: name, ...report } });
}

/** The step being run, so a failure says where. */
let step = '';

async function scroll(mode: string) {
  const el = await waitFor(() => q('[data-bench-scroll]'));
  await waitFor(() => (el.scrollHeight > 10000 ? el : null));
  await sleep(1500);
  const deltas: number[] = [];
  let last = await frame();
  const max = el.scrollHeight - el.clientHeight;
  let dir = 1;
  for (let i = 0; i < 600; i++) {
    el.scrollTop += 60 * dir;
    if (el.scrollTop >= max - 1) dir = -1;
    const now = await frame();
    deltas.push(now - last);
    last = now;
    if (dir === -1 && el.scrollTop <= 0) break;
  }
  const total = deltas.reduce((a, b) => a + b, 0);
  return {
    mode,
    frames: deltas.length,
    fps: +(deltas.length / (total / 1000)).toFixed(1),
    p50: pct(deltas, 50),
    p95: pct(deltas, 95),
    max: pct(deltas, 100),
    over20ms: deltas.filter((d) => d > 20).length,
  };
}

/** Clicks `el` and measures: sync work (handlers + render + layout), then to the next frame. */
async function measure(act: () => void) {
  await frame();
  step += ' (next)';
  const t0 = performance.now();
  act();
  // React renders a click's update in a microtask: wait one task, then lay out.
  await new Promise<void>((r) => {
    const ch = new MessageChannel();
    ch.port1.onmessage = () => r();
    ch.port2.postMessage(null);
  });
  void document.body.offsetHeight;
  const work = performance.now() - t0;
  await frame();
  return { work, frame: performance.now() - t0 };
}

function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

/** A panel's own interactions to time: `src/panels/<name>/bench.ts` exports
 *  `actions`, each run 10 times after the panel is shown. */
export type BenchAction = { name: string; run: () => void; before?: () => Promise<void> | void };
const panelBenches = import.meta.glob<BenchAction[]>('../panels/*/bench.ts', {
  eager: true,
  import: 'actions',
});

async function interact() {
  // Start from the default frame, whatever the last run left.
  await waitFor(() => q('[data-bench="toggle-sidebar"]'));
  if (!q('[data-nav-item="board"]')) q('[data-bench="toggle-sidebar"]')!.click();
  (await waitFor(() => q<HTMLElement>(`[data-nav-item="overseer"]`))).click();
  await waitFor(() => q('[data-bench="toggle-left"]'));
  for (const side of ['left', 'right'])
    if (q(`[data-bench="toggle-${side}"]`)?.getAttribute('data-active') !== 'true')
      q(`[data-bench="toggle-${side}"]`)!.click();
  await waitFor(() => q('[data-nav-item="board"]'));
  await sleep(1500); // panel chunks preload after the window is interactive
  const results: Record<string, { work: number[]; frame: number[] }> = {};
  const add = (k: string, r: { work: number; frame: number }) => {
    step = k;
    (results[k] ??= { work: [], frame: [] }).work.push(r.work);
    results[k].frame.push(r.frame);
  };
  for (let round = 0; round < 10; round++) {
    // What the harness itself costs (a task turn and a layout): subtract it.
    add('baseline (no-op)', await measure(() => {}));
    add('open board', await measure(() => q('[data-nav-item="board"]')!.click()));
    await waitFor(() => q('[data-bench-scroll]'));
    add('board → columns', await measure(() => q('[data-bench="mode-columns"]')!.click()));
    add('board → list', await measure(() => q('[data-bench="mode-list"]')!.click()));
    const filter = q<HTMLInputElement>('[data-bench="filter"]')!;
    add('type in filter', await measure(() => typeInto(filter, 'checkout')));
    add('clear filter', await measure(() => typeInto(filter, '')));
    await sleep(50);
    add('open task', await measure(() => q('[data-bench-scroll] [data-slot="list-row"]')!.click()));
    await sleep(300);
    add(
      'close task',
      await measure(() =>
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      )
    );
    await sleep(300);
    add('open overseer', await measure(() => q('[data-nav-item="overseer"]')!.click()));
    await waitFor(() => q('[role="log"]'));
    add('collapse coming in', await measure(() => q('[data-bench="toggle-left"]')!.click()));
    add('expand coming in', await measure(() => q('[data-bench="toggle-left"]')!.click()));
    add('collapse sidebar', await measure(() => q('[data-bench="toggle-sidebar"]')!.click()));
    add('expand sidebar', await measure(() => q('[data-bench="toggle-sidebar"]')!.click()));
  }
  for (const [path, actions] of Object.entries(panelBenches)) {
    const name = path.split('/').at(-2)!;
    for (let round = 0; round < 10; round++) {
      await measure(() => q(`[data-nav-item="${name}"]`)?.click());
      await sleep(100);
      for (const a of actions) {
        await a.before?.();
        add(`${name}: ${a.name}`, await measure(a.run));
        await sleep(50);
      }
    }
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(results)) {
    out[k] = {
      workP50: pct(v.work, 50),
      workMax: pct(v.work, 100),
      frameP50: pct(v.frame, 50),
      frameMax: pct(v.frame, 100),
    };
  }
  return { actions: out };
}
