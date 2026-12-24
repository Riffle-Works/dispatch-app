// A browser in the dock. In the app it is a native child webview laid over
// the pane (`browser_*` in src-tauri/src/browser.rs), hidden whenever the pane
// or the window is, closed with the pane (kept, hidden, while the session's
// agent is using it: `browser_leave`); pages cannot call Dispatch. In the
// browser dev harness, where no native webview exists, it is an iframe.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ArrowLeftIcon, ArrowRightIcon, RotateCwIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Empty } from '@/components/Empty';
import { inTauri } from '@/core/store';
import { IconButton } from '@/ui/ai/icon-button';
import { InputGroup, InputGroupInput } from '@/ui/input-group';
import { Spinner } from '@/ui/spinner';

import type { Session } from '../sessions/model';
import { normalizeUrl, webviewId } from './browser';
import { Tip } from './tip';

type Rect = { x: number; y: number; w: number; h: number };

function rectOf(el: HTMLElement): Rect {
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

/** Whether the window is on screen (`visibilitychange`). */
function useWindowShown() {
  const [shown, setShown] = useState(() => !document.hidden);
  useEffect(() => {
    const on = () => setShown(!document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return shown;
}

export function BrowserPane({ session: s, visible }: { session: Session; visible: boolean }) {
  const id = webviewId(s.id);
  const saved = `session.browser.${s.id}`;
  const [page, setPage] = useState<string | null>(() => localStorage.getItem(saved));
  const [text, setText] = useState(page ?? '');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // Native until the first open says otherwise (the dev bridge has no webviews).
  const [native, setNative] = useState(inTauri);
  const [frameKey, setFrameKey] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const open = useRef(false);
  const windowShown = useWindowShown();
  const shown = visible && windowShown;
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const first = useRef(page);

  const remember = useCallback(
    (url: string) => {
      setPage(url);
      setText(url);
      localStorage.setItem(saved, url);
    },
    [saved]
  );

  const go = useCallback(
    async (url: string) => {
      remember(url);
      setErr(null);
      if (!native || !host.current) return;
      try {
        if (open.current) await invoke('browser_go', { id, action: 'url', url });
        else {
          await invoke('browser_open', { id, url, rect: rectOf(host.current) });
          open.current = true;
          await invoke('browser_show', { id, visible: shown });
        }
      } catch (e) {
        if (!open.current) setNative(false);
        else setErr(String(e));
      }
    },
    [id, native, remember, shown]
  );
  const goRef = useRef(go);
  goRef.current = go;

  // Lays a page the agent opened over the pane.
  const adopt = useCallback(
    async (url: string) => {
      if (!host.current) return;
      open.current = true;
      remember(url);
      await invoke('browser_bounds', { id, rect: rectOf(host.current) });
      await invoke('browser_show', { id, visible: shownRef.current });
    },
    [id, remember]
  );

  // Take the page that is open, or reopen the last one; leave with the pane.
  useEffect(() => {
    let live = true;
    void invoke<string | null>('browser_page', { id })
      .catch(() => null)
      .then((url) => {
        if (!live || open.current) return;
        if (url) void adopt(url).catch(() => {});
        else if (first.current) void goRef.current(first.current);
      });
    return () => {
      live = false;
      if (open.current) void invoke('browser_leave', { id }).catch(() => {});
      open.current = false;
    };
  }, [id, adopt]);

  // The address bar follows links clicked inside the page.
  useEffect(() => {
    if (!native) return;
    const un = listen<{ id: string; url: string; loading: boolean }>('browser://page', (e) => {
      if (e.payload.id !== id) return;
      setLoading(e.payload.loading);
      if (e.payload.loading) return;
      if (open.current) remember(e.payload.url);
      else void adopt(e.payload.url).catch(() => {});
    });
    return () => void un.then((f) => f());
  }, [id, native, remember, adopt]);

  // Keep the webview over the pane, and hidden when the pane is.
  useEffect(() => {
    if (!native || !open.current) return;
    void invoke('browser_show', { id, visible: shown }).catch(() => {});
  }, [id, native, shown]);
  useEffect(() => {
    const el = host.current;
    if (!native || !el) return;
    const move = () => open.current && void invoke('browser_bounds', { id, rect: rectOf(el) }).catch(() => {});
    const ro = new ResizeObserver(move);
    ro.observe(el);
    window.addEventListener('resize', move);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', move);
    };
  }, [id, native]);

  const step = (action: 'back' | 'forward' | 'reload') => {
    if (!native) return action === 'reload' && setFrameKey((k) => k + 1);
    if (open.current) void invoke('browser_go', { id, action }).catch((e) => setErr(String(e)));
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <form
        className="flex shrink-0 items-center gap-1 px-2 py-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          const url = normalizeUrl(text);
          if (url) void go(url);
          else setErr('Not a web address.');
        }}
      >
        <Tip label="Back">
          <IconButton label="Back" className="size-6" disabled={!page || !native} onClick={() => step('back')}>
            <ArrowLeftIcon />
          </IconButton>
        </Tip>
        <Tip label="Forward">
          <IconButton label="Forward" className="size-6" disabled={!page || !native} onClick={() => step('forward')}>
            <ArrowRightIcon />
          </IconButton>
        </Tip>
        <Tip label="Reload">
          <IconButton label="Reload" className="size-6" disabled={!page} onClick={() => step('reload')}>
            {loading ? <Spinner /> : <RotateCwIcon />}
          </IconButton>
        </Tip>
        <InputGroup className="h-6">
          <InputGroupInput
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => e.target.select()}
            placeholder="URL"
            aria-label="Address"
            spellCheck={false}
          />
        </InputGroup>
      </form>
      {err && <p className="text-state-failed font-book px-3 pb-1 text-[12px] [overflow-wrap:anywhere]">{err}</p>}
      <div ref={host} className="relative min-h-0 flex-1">
        {!page ? (
          <Empty className="absolute inset-0 flex items-center justify-center">No page.</Empty>
        ) : !native ? (
          <iframe
            key={frameKey}
            src={page}
            title="Browser"
            className="size-full border-0 bg-white"
            sandbox="allow-scripts allow-forms allow-same-origin allow-popups"
          />
        ) : null}
      </div>
    </div>
  );
}
