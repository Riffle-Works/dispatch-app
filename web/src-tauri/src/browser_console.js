// Keeps what a Browser pane's page logs, errors included, for `browser.act`'s
// `console`. Runs before the page's own scripts, in every page it opens.
(() => {
  const kept = [];
  Object.defineProperty(window, '__dispatchConsole', { value: kept });
  const say = (v) => {
    if (typeof v === 'string') return v;
    if (v instanceof Error) return v.stack ? `${v}\n${v.stack}` : String(v);
    try {
      return JSON.stringify(v) ?? String(v);
    } catch {
      return String(v);
    }
  };
  const keep = (level, args) => {
    kept.push(`${level}: ${args.map(say).join(' ')}`.slice(0, 1000));
    if (kept.length > 200) kept.shift();
  };
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
    const own = console[level];
    console[level] = (...args) => {
      keep(level, args);
      own.apply(console, args);
    };
  }
  addEventListener('error', (e) => keep('error', [e.error ?? e.message ?? 'a resource did not load']), true);
  addEventListener('unhandledrejection', (e) => {
    // Tauri's own scripts, refused in a page like this one (`only_main`).
    if (!/Permissions associated with this command|not available to this page/.test(String(e.reason)))
      keep('error', ['unhandled rejection', e.reason]);
  });
})();
