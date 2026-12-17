// Links that leave the app open in the person's browser. A Tauri webview
// does nothing with `window.open` or `target="_blank"`, so every outside link
// goes through `open`: buttons call it, and `routeLinks` sends it each click
// on an `<a>` to another site. Relative imports only, so `node --test` runs it.

export type Open = (url: string) => Promise<void>;

/** The outside URL a click on `href` goes to, or null when it stays in the
 *  app (same origin, `dispatch:` and other schemes, `#` anchors). */
export function outsideHref(href: string, here: string): string | null {
  let u: URL;
  try {
    u = new URL(href, here);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  // By scheme and host: `tauri://` pages have an opaque ("null") origin.
  const h = new URL(here);
  return u.protocol === h.protocol && u.host === h.host ? null : u.href;
}

/** Sends each plain click on a link to another site to `open` instead. */
export function routeLinks(doc: Document, open: Open): () => void {
  const onClick = (e: MouseEvent) => {
    if (e.defaultPrevented || e.button > 1) return;
    const t = e.target as Element | null;
    const a = typeof t?.closest === 'function' ? t.closest('a[href]') : null;
    const url = a && outsideHref(a.getAttribute('href')!, doc.location.href);
    if (!url) return;
    e.preventDefault();
    void open(url).catch(() => undefined);
  };
  doc.addEventListener('click', onClick);
  doc.addEventListener('auxclick', onClick);
  return () => {
    doc.removeEventListener('click', onClick);
    doc.removeEventListener('auxclick', onClick);
  };
}

/** Starts a browser sign-in: `start` asks the core for it, then its
 *  authorize URL goes to `open`. `opened` is false when the browser could
 *  not be opened, so the page shows the link itself. */
export async function signInWith<W extends { authorizeUrl?: string | null }>(
  start: () => Promise<W>,
  open: Open
): Promise<{ who: W; opened: boolean }> {
  const who = await start();
  if (!who.authorizeUrl) return { who, opened: false };
  try {
    await open(who.authorizeUrl);
    return { who, opened: true };
  } catch {
    return { who, opened: false };
  }
}
