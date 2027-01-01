// A browser in the dock. In the app it is a native child webview laid over
// the pane (`browser_*` in src-tauri/src/browser.rs), hidden whenever the pane
// or the window is, closed with the pane (kept, hidden, while the session's
// agent is using it: `browser_leave`); pages cannot call Dispatch. The agent's
// page is a webview of its own, signed out of everything until the person
// shares a site's sign-in (the key; the host asks them to confirm). In the
// browser dev harness, where no native webview exists, it is an iframe.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { ArrowLeftIcon, ArrowRightIcon, KeyRoundIcon, RotateCwIcon } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';

import { Empty } from '@/components/Empty';
import { inTauri } from '@/core/store';
import { IconButton } from '@/ui/ai/icon-button';
import { InputGroup, InputGroupInput } from '@/ui/input-group';
import { Spinner } from '@/ui/spinner';
import { Tabs, TabsList, TabsTrigger } from '@/ui/tabs';

import type { Session } from '../sessions/model';
import { agentWebviewId, normalizeUrl, originOf, type Side, sideOf, webviewId } from './browser';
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

const savedPage = (session: string) => `session.browser.${session}`;

export function BrowserPane({ session: s, visible }: { session: Session; visible: boolean }) {
  const agentId = agentWebviewId(s.id);
  const pickedKey = `session.browser.side.${s.id}`;
  const [agent, setAgent] = useState(false);
  const [picked, setPicked] = useState(() => localStorage.getItem(pickedKey) as Side | null);
  // Settled when the agent's page turns up, not each time yours changes.
  const [yours, setYours] = useState(false);

  useEffect(() => {
    let live = true;
    const found = () => {
      if (!live) return;
      setYours(!!localStorage.getItem(savedPage(s.id)));
      setAgent(true);
    };
    void invoke<string | null>('browser_page', { id: agentId })
      .then((url) => url && found())
      .catch(() => {});
    const un = agent ? null : listen<{ id: string }>('browser://page', (e) => e.payload.id === agentId && found());
    return () => {
      live = false;
      void un?.then((f) => f());
    };
  }, [agent, agentId, s.id]);

  const side = sideOf(agent, picked, yours);
  const pick = (to: Side) => {
    setPicked(to);
    localStorage.setItem(pickedKey, to);
  };
  const sides = agent && (
    <Tabs value={side} onValueChange={(v) => pick(v as Side)} className="shrink-0">
      <TabsList aria-label="Whose page" className="h-6!">
        <TabsTrigger value="you" className="h-6">
          You
        </TabsTrigger>
        <TabsTrigger value="agent" className="h-6">
          Agent
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
  return (
    <>
      <div className={side === 'you' ? 'h-full' : 'hidden'}>
        <BrowserView session={s.id} side="you" visible={visible && side === 'you'} sides={sides} />
      </div>
      {agent && (
        <div className={side === 'agent' ? 'h-full' : 'hidden'}>
          <BrowserView session={s.id} side="agent" visible={visible && side === 'agent'} sides={sides} />
        </div>
      )}
    </>
  );
}

function BrowserView({ session, side, visible, sides }: { session: string; side: Side; visible: boolean; sides: ReactNode }) {
  const agents = side === 'agent';
  const id = agents ? agentWebviewId(session) : webviewId(session);
  const saved = savedPage(session);
  // An agent's page is not reopened: its sign-ins went with it.
  const [page, setPage] = useState<string | null>(() => (agents ? null : localStorage.getItem(saved)));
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
      if (!agents) localStorage.setItem(saved, url);
    },
    [agents, saved]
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

  // The sites this agent may use as the person.
  const [shared, setShared] = useState<string[]>([]);
  const look = useCallback(() => {
    if (agents) void invoke<string[]>('browser_shared', { id }).then(setShared, () => {});
  }, [agents, id]);
  useEffect(look, [look, page]);
  const origin = originOf(page);
  const isShared = !!origin && shared.includes(origin);
  const share = async () => {
    setErr(null);
    try {
      // Either way the page is a new one; null when they said no.
      const url = await invoke<string | null>(isShared ? 'browser_unshare' : 'browser_share', { id });
      if (url) await adopt(url);
    } catch (e) {
      setErr(String(e));
    }
    look();
  };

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
        {sides}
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
        {agents && (
          <Tip label={isShared ? 'Stop sharing your sign-in' : 'Share your sign-in'}>
            <IconButton
              label={isShared ? 'Stop sharing your sign-in' : 'Share your sign-in'}
              className="size-6"
              active={isShared}
              filled={isShared}
              aria-pressed={isShared}
              disabled={!origin || !native}
              onClick={() => void share()}
            >
              <KeyRoundIcon />
            </IconButton>
          </Tip>
        )}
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
