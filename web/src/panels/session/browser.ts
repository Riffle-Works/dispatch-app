// The Browser pane's address field and webview naming, kept pure for tests.

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i;
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const BARE_SCHEME = /^(javascript|data|file|about|mailto|blob):/i;

/** A typed address made whole: `example.com` → https, `localhost:3000` → http.
 *  Anything that is not an http(s) page is null. */
export function normalizeUrl(input: string): string | null {
  const s = input.trim();
  if (!s || /\s/.test(s) || BARE_SCHEME.test(s)) return null;
  const whole = SCHEME.test(s) ? s : `${LOCAL.test(s) ? 'http' : 'https'}://${s}`;
  try {
    const u = new URL(whole);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** The pane's webview id: Tauri's `browser_*` commands take `[A-Za-z0-9_-]`. */
export function webviewId(session: string): string {
  return session.replace(/[^A-Za-z0-9_-]/g, '_');
}
