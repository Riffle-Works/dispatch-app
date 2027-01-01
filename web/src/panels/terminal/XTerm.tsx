// One terminal the core holds, drawn by xterm.js. Attaches through the host
// (`terminal_attach`: its own core connection), writes what it streams
// (`terminal://output`, base64; `repaint` redraws from scratch), types and
// resizes back through `terminal_call`, and detaches on unmount: the program
// keeps running. An ended terminal can't be attached to; it shows its saved
// screen (`terminal.read`), read-only. Lazy-loaded: xterm is its own chunk.
import '@xterm/xterm/css/xterm.css';
import './terminal.css';

import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { FitAddon } from '@xterm/addon-fit';
import { type ITheme, Terminal } from '@xterm/xterm';
import { useEffect, useRef } from 'react';

import { call } from '@/core/store';
import { commandKey, onWindows } from '@/lib/platform';

type Output = { attach: string; data: string; repaint?: boolean };
type Closed = { attach: string; reason?: string; exitCode?: number | null };

function bytes(b64: string) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** The window's tokens as xterm's colours, read from the element it sits in. */
function themeOf(el: HTMLElement): ITheme {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  const dark = document.documentElement.dataset.theme === 'dark';
  return {
    background: v('--surface-panel'),
    foreground: v('--text-primary'),
    cursor: v('--text-primary'),
    cursorAccent: v('--surface-panel'),
    selectionBackground: dark ? 'rgba(94,106,210,0.38)' : 'rgba(94,106,210,0.22)',
    red: v('--red'),
    green: v('--green'),
    yellow: v('--amber'),
    blue: v('--accent'),
    cyan: v('--teal'),
    brightBlack: v('--text-ghost'),
    // Light panels need dark "white": ANSI white on #f9f9fa is unreadable.
    ...(dark
      ? {}
      : { white: v('--text-muted'), brightWhite: v('--text-secondary'), black: v('--text-primary') }),
  };
}

export default function XTerm({
  terminal,
  live,
  onClosed,
}: {
  terminal: string;
  live: boolean;
  onClosed?: (c: Closed) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const closedRef = useRef(onClosed);
  closedRef.current = onClosed;

  useEffect(() => {
    const el = host.current!;
    const term = new Terminal({
      fontFamily: getComputedStyle(el).getPropertyValue('--font-mono').trim() || 'monospace',
      fontSize: 12,
      lineHeight: 1.2,
      scrollback: 5000,
      cursorBlink: false,
      disableStdin: !live,
      theme: themeOf(el),
      allowProposedApi: false,
    });
    // ⌘C copies the selection (and isn't sent as ^C); with nothing selected
    // it falls through to the program. ⌘V pastes through the textarea. On
    // Windows the same with Ctrl, as its own terminals do: a copy clears the
    // selection, so the next Ctrl+C interrupts.
    term.attachCustomKeyEventHandler((e) => {
      if (e.type !== 'keydown' || !commandKey(e) || e.altKey) return true;
      if (onWindows && e.key.toLowerCase() === 'v') return false;
      if (e.key !== 'c' || !term.hasSelection()) return true;
      void navigator.clipboard?.writeText(term.getSelection()).catch(() => {});
      if (onWindows) {
        e.preventDefault();
        term.clearSelection();
      }
      return false;
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    try {
      fit.fit();
    } catch {}

    let gone = false;
    let attach: string | null = null;
    // Output can arrive before `terminal_attach` answers (the first screen):
    // hold it until the attachment's id is known.
    const early: Output[] = [];
    const write = (o: Output) => {
      if (o.repaint) term.reset();
      term.write(bytes(o.data));
    };
    const unlisten = Promise.all([
      listen<Output>('terminal://output', (e) => {
        if (attach === null) early.push(e.payload);
        else if (e.payload.attach === attach) write(e.payload);
      }),
      listen<Closed>('terminal://closed', (e) => {
        if (e.payload.attach !== attach) return;
        term.options.disableStdin = true;
        closedRef.current?.(e.payload);
      }),
    ]);

    // Keys go out in order, coalesced while a call is in flight.
    let pending = '';
    let sending = false;
    const flush = async () => {
      if (sending || !attach || pending === '') return;
      sending = true;
      const text = pending;
      pending = '';
      try {
        await invoke('terminal_call', { attach, method: 'terminal.input', params: { attach, text } });
      } catch {}
      sending = false;
      void flush();
    };
    const typed = term.onData((d) => {
      pending += d;
      void flush();
    });
    const tell = (method: string, params: Record<string, unknown>) => {
      if (attach)
        void invoke('terminal_call', { attach, method, params: { attach, ...params } }).catch(() => {});
    };
    const resized = term.onResize(({ cols, rows }) => tell('terminal.resize', { cols, rows }));
    const ta = term.textarea;
    const onFocus = () => tell('terminal.focus', { focused: true });
    const onBlur = () => tell('terminal.focus', { focused: false });
    ta?.addEventListener('focus', onFocus);
    ta?.addEventListener('blur', onBlur);

    // Fit on every size change, once per frame at most.
    let raf = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        try {
          fit.fit();
        } catch {}
      });
    });
    ro.observe(el);

    // Follow light/dark: the shell sets `data-theme` on <html>.
    const mo = new MutationObserver(() => (term.options.theme = themeOf(el)));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    const showSaved = async () => {
      try {
        const r = await call('terminal.read', { terminal, history: 5000 });
        if (gone) return;
        term.write([...r.history, ...r.screen].join('\r\n').replace(/\s+$/, ''));
      } catch (e) {
        if (!gone) term.write(`\x1b[2m${String((e as { message?: string })?.message ?? e)}\x1b[0m`);
      }
    };

    void (async () => {
      await unlisten;
      if (gone) return;
      if (!live) return showSaved();
      try {
        const r = await invoke<{ attach: string }>('terminal_attach', {
          params: { terminal, cols: term.cols, rows: term.rows },
        });
        if (gone) {
          void invoke('terminal_detach', { attach: r.attach });
          return;
        }
        attach = r.attach;
        for (const o of early.splice(0)) if (o.attach === attach) write(o);
        term.focus();
      } catch {
        if (!gone) await showSaved();
      }
    })();

    return () => {
      gone = true;
      if (attach) void invoke('terminal_detach', { attach }).catch(() => {});
      void unlisten.then((fs) => fs.forEach((f) => f()));
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      ta?.removeEventListener('focus', onFocus);
      ta?.removeEventListener('blur', onBlur);
      typed.dispose();
      resized.dispose();
      term.dispose();
    };
  }, [terminal, live]);

  return <div ref={host} data-terminal={terminal} className="h-full w-full" />;
}
