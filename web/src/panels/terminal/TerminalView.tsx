// One terminal the core holds, drawn by libghostty (`ghostty-web`: Ghostty's
// own terminal core as WebAssembly, painting a canvas). Attaches through the
// host (`terminal_attach`: its own core connection), writes what it streams
// (`terminal://output`, base64; `repaint` redraws from scratch), types and
// resizes back through `terminal_call`, and detaches on unmount: the program
// keeps running. An ended terminal can't be attached to; it shows its saved
// screen (`terminal.read`), read-only. Lazy-loaded: the library is its own chunk.
import './terminal.css';

import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { FitAddon, init, type ITheme, Terminal } from 'ghostty-web';
import { useEffect, useRef, useState } from 'react';

import { call } from '@/core/store';
import { commandKey, onWindows } from '@/lib/platform';
import { openOutside } from '@/shell/outside';

type Output = { attach: string; data: string; repaint?: boolean };
type Closed = { attach: string; reason?: string; exitCode?: number | null };
type Input = { text: string } | { data: string };

const FONT_SIZE = 12;

function bytes(b64: string) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** The window's tokens as the terminal's colours, read from the element it sits in. */
function themeOf(el: HTMLElement): ITheme {
  const css = getComputedStyle(el);
  const v = (name: string) => css.getPropertyValue(name).trim();
  const dark = document.documentElement.dataset.theme === 'dark';
  // Bright colours are the same inks: the library's own are too pale on a light panel.
  const inks = { Red: v('--red'), Green: v('--green'), Yellow: v('--amber'), Blue: v('--accent'), Magenta: v('--violet'), Cyan: v('--teal') };
  return {
    background: v('--surface-panel'),
    foreground: v('--text-primary'),
    cursor: v('--text-primary'),
    cursorAccent: v('--surface-panel'),
    selectionBackground: dark ? 'rgba(94,106,210,0.38)' : 'rgba(94,106,210,0.22)',
    selectionForeground: v('--text-primary'),
    ...Object.fromEntries(Object.entries(inks).flatMap(([k, c]) => [[k.toLowerCase(), c], [`bright${k}`, c]])),
    brightBlack: v('--text-ghost'),
    // Light panels need dark "white": ANSI white on #f9f9fa is unreadable.
    ...(dark
      ? {}
      : { white: v('--text-muted'), brightWhite: v('--text-secondary'), black: v('--text-primary') }),
  };
}

export default function TerminalView({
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
  const [failed, setFailed] = useState(false);
  // Once attached it stays so: a program that ends leaves its screen as it was.
  const attachable = useRef({ terminal, live });
  if (attachable.current.terminal !== terminal) attachable.current = { terminal, live };

  useEffect(() => {
    const el = host.current!;
    let gone = false;
    let undo = () => {};
    setFailed(false);
    const family = getComputedStyle(el).getPropertyValue('--font-mono').trim() || 'monospace';
    void Promise.all([
      init(),
      // The cell is measured from the font, so it has to be there first.
      document.fonts?.load(`${FONT_SIZE}px ${family}`).catch(() => {}),
    ])
      .then(() => {
        if (!gone) undo = start(el, family, terminal, attachable.current.live, (c) => closedRef.current?.(c));
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
      undo();
    };
  }, [terminal]);

  return (
    <div className="h-full w-full">
      {failed && <p className="text-state-failed font-book text-[12px]">The terminal could not be drawn.</p>}
      <div ref={host} data-terminal={terminal} className="h-full w-full overflow-hidden" />
    </div>
  );
}

/** Draws `terminal` in `el`; the returned function stops, and detaches. */
function start(el: HTMLElement, fontFamily: string, terminal: string, live: boolean, closed: (c: Closed) => void) {
  const term = new Terminal({
    fontFamily,
    fontSize: FONT_SIZE,
    scrollback: 5000,
    cursorBlink: false,
    disableStdin: !live,
    autoFocus: false,
    copyOnSelect: false,
    theme: themeOf(el),
    onLinkActivate: (url) => void Promise.resolve(openOutside(url)).catch(() => {}),
  });
  // ⌘C copies the selection; the window's own ⌘ keys are the window's. On
  // Windows Ctrl is the program's too: only Ctrl+V, and Ctrl+C over a
  // selection, are not. A copy clears it, so the next Ctrl+C interrupts.
  term.attachCustomKeyEventHandler((e) => {
    if (!commandKey(e) || (onWindows && e.altKey)) return !e.metaKey;
    const copies = e.key.toLowerCase() === 'c' && !e.shiftKey && term.hasSelection();
    if (copies && e.type === 'keydown') {
      e.preventDefault();
      void navigator.clipboard?.writeText(term.getSelection()).catch(() => {});
      if (onWindows) term.clearSelection();
    }
    return onWindows && !copies && e.key.toLowerCase() !== 'v';
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open(el);
  const fitNow = () => {
    try {
      fit.fit();
    } catch {
      // Not laid out yet: the next size change fits it.
    }
  };
  fitNow();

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
      closed(e.payload);
    }),
  ]);

  // Keys go out in order, coalesced while a call is in flight.
  const pending: Input[] = [];
  let sending = false;
  const flush = async () => {
    if (sending || !attach || pending.length === 0) return;
    sending = true;
    const next = pending.shift()!;
    while ('text' in next && pending[0] && 'text' in pending[0]) next.text += (pending.shift() as { text: string }).text;
    try {
      await invoke('terminal_call', { attach, method: 'terminal.input', params: { attach, ...next } });
    } catch {
      // It ended: what was typed has nowhere to go.
    }
    sending = false;
    void flush();
  };
  const type = (input: Input) => {
    pending.push(input);
    void flush();
  };
  term.onData((text) => type({ text }));
  // Bytes that are no text (an old mouse report).
  term.onBinary((raw) => type({ data: btoa(raw) }));
  const tell = (method: string, params: Record<string, unknown>) => {
    if (attach) void invoke('terminal_call', { attach, method, params: { attach, ...params } }).catch(() => {});
  };
  term.onResize(({ cols, rows }) => tell('terminal.resize', { cols, rows }));
  const onFocus = () => tell('terminal.focus', { focused: true });
  const onBlur = () => tell('terminal.focus', { focused: false });
  el.addEventListener('focusin', onFocus);
  el.addEventListener('focusout', onBlur);

  // Fit on every size change, once per frame at most.
  let raf = 0;
  const ro = new ResizeObserver(() => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(fitNow);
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
      if (gone) return;
      term.options.disableStdin = true;
      await showSaved();
    }
  })();

  return () => {
    gone = true;
    if (attach) void invoke('terminal_detach', { attach }).catch(() => {});
    void unlisten.then((fs) => fs.forEach((f) => f()));
    cancelAnimationFrame(raf);
    ro.disconnect();
    mo.disconnect();
    el.removeEventListener('focusin', onFocus);
    el.removeEventListener('focusout', onBlur);
    term.dispose();
  };
}
