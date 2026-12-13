// Loading the other panels' chunks after launch without competing with it:
// a few at a time, each batch when the page is idle and the last has loaded.

type Idle = (f: () => void) => void;

/** `requestIdleCallback` where the webview has it (WebKit may not), else a short timeout. */
const whenIdle: Idle = (f) => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => f(), { timeout: 2000 });
  else setTimeout(f, 200);
};

/** Runs `loads` `batch` at a time, each batch in an idle moment once the one
 *  before has settled. A load that fails is skipped; the panel loads when opened. */
export function preloadIdle(loads: (() => Promise<unknown>)[], batch = 3, idle: Idle = whenIdle) {
  let next = 0;
  const step = () => {
    if (next >= loads.length) return;
    const now = loads.slice(next, next + batch);
    next += now.length;
    void Promise.allSettled(now.map((load) => load())).then(() => idle(step));
  };
  idle(step);
}
