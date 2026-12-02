//! Question 5's stub: one pane showing a local shell in a pty.
//!
//! Phase 3's held terminals are not ready, so this owns its own pty through
//! `alacritty_terminal` (VT parser, grid, scrollback, pty and reader thread;
//! the same crate Zed's terminal uses). The pane draws the grid as one text
//! line per row with color runs, sends keys to the pty, and resizes the grid
//! and the pty when its bounds change. A held terminal would replace the pty
//! with bytes from the core; the drawing and input halves would stay.

use std::borrow::Cow;
use std::sync::Arc;

use alacritty_terminal::event::{Event as TermEvent, EventListener, WindowSize};
use alacritty_terminal::event_loop::{EventLoop, EventLoopSender, Msg};
use alacritty_terminal::grid::Dimensions;
use alacritty_terminal::sync::FairMutex;
use alacritty_terminal::term::cell::Flags;
use alacritty_terminal::term::{Config, Term};
use alacritty_terminal::tty::{self, Options, Shell};
use alacritty_terminal::vte::ansi::{Color, NamedColor};
use gpui::{
    App, Bounds, Context, FocusHandle, Focusable, Hsla, IntoElement, KeyDownEvent, ParentElement, Pixels, Render, SharedString, Styled,
    StyledText, TextRun, Window, canvas, div, font, prelude::*, px, rgb,
};

const FONT_SIZE: f32 = 13.0;
const LINE_HEIGHT: f32 = 17.0;

#[derive(Clone, Copy)]
struct Size {
    cols: usize,
    lines: usize,
}

impl Dimensions for Size {
    fn total_lines(&self) -> usize {
        self.lines
    }
    fn screen_lines(&self) -> usize {
        self.lines
    }
    fn columns(&self) -> usize {
        self.cols
    }
}

/// Wakes the window when the pty has new output.
#[derive(Clone)]
struct Listener(futures::channel::mpsc::UnboundedSender<TermEvent>);

impl EventListener for Listener {
    fn send_event(&self, event: TermEvent) {
        let _ = self.0.unbounded_send(event);
    }
}

pub struct TerminalPane {
    term: Arc<FairMutex<Term<Listener>>>,
    pty: EventLoopSender,
    size: Size,
    cell_width: Pixels,
    focus: FocusHandle,
    pub redraws: u64,
}

impl TerminalPane {
    pub fn new(window: &mut Window, cx: &mut Context<Self>) -> anyhow::Result<Self> {
        let size = Size { cols: 80, lines: 24 };
        let (tx, mut rx) = futures::channel::mpsc::unbounded();
        let listener = Listener(tx);
        let term = Arc::new(FairMutex::new(Term::new(Config::default(), &size, listener.clone())));
        let shell = std::env::var("SPIKE_SHELL").unwrap_or_else(|_| "/bin/zsh".into());
        let mut env = std::collections::HashMap::new();
        env.insert("TERM".into(), "xterm-256color".into());
        env.insert("PS1".into(), "spike$ ".into());
        let options = Options {
            shell: Some(Shell::new(shell, vec!["-f".into()])),
            working_directory: None,
            drain_on_exit: false,
            env,
        };
        let pty = tty::new(&options, window_size(size, px(8.)), 0)?;
        let event_loop = EventLoop::new(term.clone(), listener, pty, false, false)?;
        let sender = event_loop.channel();
        event_loop.spawn();

        // Coalesce wakeups: one redraw per batch of pty output.
        cx.spawn_in(window, async move |this, cx| {
            use futures::StreamExt;
            while let Some(ev) = rx.next().await {
                let mut writes = vec![];
                for ev in std::iter::once(ev).chain(std::iter::from_fn(|| rx.try_recv().ok())) {
                    match ev {
                        TermEvent::PtyWrite(s) => writes.push(s),
                        TermEvent::ChildExit(code) => println!("terminal-exit {code:?}"),
                        _ => {}
                    }
                }
                let ok = this.update(cx, |pane, cx| {
                    for w in writes {
                        let _ = pane.pty.send(Msg::Input(Cow::Owned(w.into_bytes())));
                    }
                    cx.notify();
                });
                if ok.is_err() {
                    return;
                }
            }
        })
        .detach();

        let font_id = window.text_system().resolve_font(&font("Menlo"));
        let cell_width = window.text_system().advance(font_id, px(FONT_SIZE), 'm').map(|s| s.width).unwrap_or(px(8.));
        Ok(TerminalPane { term, pty: sender, size, cell_width, focus: cx.focus_handle(), redraws: 0 })
    }

    pub fn type_text(&self, text: &str) {
        let _ = self.pty.send(Msg::Input(Cow::Owned(text.as_bytes().to_vec())));
    }

    /// The visible screen as plain text, for checks that cannot look at pixels.
    pub fn screen_text(&self) -> String {
        let term = self.term.lock();
        let mut out = String::new();
        let mut line = None;
        for cell in term.renderable_content().display_iter {
            if line != Some(cell.point.line) {
                if line.is_some() {
                    out.push('\n');
                }
                line = Some(cell.point.line);
            }
            out.push(cell.c);
        }
        out.lines().map(str::trim_end).collect::<Vec<_>>().join("\n").trim_end().to_owned()
    }

    pub fn grid_size(&self) -> (usize, usize) {
        (self.size.cols, self.size.lines)
    }

    /// Fits the grid and the pty to the pane's bounds, when they changed.
    fn fit(&mut self, bounds: Bounds<Pixels>) -> bool {
        let cols = ((bounds.size.width / self.cell_width).floor() as usize).max(2);
        let lines = ((bounds.size.height / px(LINE_HEIGHT)).floor() as usize).max(1);
        if cols == self.size.cols && lines == self.size.lines {
            return false;
        }
        self.size = Size { cols, lines };
        self.term.lock().resize(self.size);
        let _ = self.pty.send(Msg::Resize(window_size(self.size, self.cell_width)));
        println!("terminal-resize {cols}x{lines} pane={:?}", bounds.size);
        true
    }

    fn on_key(&mut self, ev: &KeyDownEvent, _window: &mut Window, cx: &mut Context<Self>) {
        if let Some(bytes) = key_bytes(ev) {
            let _ = self.pty.send(Msg::Input(Cow::Owned(bytes)));
            cx.stop_propagation();
        }
    }
}

fn window_size(size: Size, cell_width: Pixels) -> WindowSize {
    WindowSize {
        num_lines: size.lines as u16,
        num_cols: size.cols as u16,
        cell_width: f32::from(cell_width) as u16,
        cell_height: LINE_HEIGHT as u16,
    }
}

/// What a key press sends to a shell. Covers what the spike needs, not every key.
fn key_bytes(ev: &KeyDownEvent) -> Option<Vec<u8>> {
    let k = &ev.keystroke;
    if k.modifiers.control && k.key.len() == 1 {
        let c = k.key.as_bytes()[0].to_ascii_lowercase();
        if c.is_ascii_lowercase() {
            return Some(vec![c - b'a' + 1]);
        }
    }
    let fixed: &[u8] = match k.key.as_str() {
        "enter" => b"\r",
        "backspace" => b"\x7f",
        "tab" => b"\t",
        "escape" => b"\x1b",
        "up" => b"\x1b[A",
        "down" => b"\x1b[B",
        "right" => b"\x1b[C",
        "left" => b"\x1b[D",
        "space" => b" ",
        _ => return k.key_char.as_ref().map(|s| s.as_bytes().to_vec()),
    };
    Some(fixed.to_vec())
}

fn named(c: NamedColor) -> u32 {
    use NamedColor::*;
    match c {
        Black => 0x1b1d22,
        Red => 0xe5534b,
        Green => 0x57ab5a,
        Yellow => 0xd29922,
        Blue => 0x539bf5,
        Magenta => 0xb083f0,
        Cyan => 0x39c5cf,
        White => 0xd6d9df,
        BrightBlack => 0x768390,
        BrightRed => 0xff938a,
        BrightGreen => 0x6bc46d,
        BrightYellow => 0xdaaa3f,
        BrightBlue => 0x6cb6ff,
        BrightMagenta => 0xdcbdfb,
        BrightCyan => 0x56d4dd,
        BrightWhite => 0xf0f3f6,
        Background => 0x15171b,
        _ => 0xd6d9df,
    }
}

fn indexed(i: u8) -> u32 {
    const NAMED: [NamedColor; 16] = {
        use NamedColor::*;
        [Black, Red, Green, Yellow, Blue, Magenta, Cyan, White, BrightBlack, BrightRed, BrightGreen, BrightYellow, BrightBlue, BrightMagenta, BrightCyan, BrightWhite]
    };
    match i {
        0..=15 => named(NAMED[i as usize]),
        16..=231 => {
            let i = i - 16;
            let s = |v: u8| if v == 0 { 0 } else { 55 + v as u32 * 40 };
            (s(i / 36) << 16) | (s((i / 6) % 6) << 8) | s(i % 6)
        }
        _ => {
            let g = 8 + (i as u32 - 232) * 10;
            (g << 16) | (g << 8) | g
        }
    }
}

fn color(c: Color) -> Hsla {
    rgb(match c {
        Color::Named(n) => named(n),
        Color::Spec(s) => ((s.r as u32) << 16) | ((s.g as u32) << 8) | s.b as u32,
        Color::Indexed(i) => indexed(i),
    })
    .into()
}

impl Focusable for TerminalPane {
    fn focus_handle(&self, _cx: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl Render for TerminalPane {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.redraws += 1;
        let base = font("Menlo");
        let mut rows: Vec<(String, Vec<TextRun>)> = vec![(String::new(), vec![]); self.size.lines];
        {
            let term = self.term.lock();
            let content = term.renderable_content();
            let cursor = content.cursor.point;
            let offset = content.display_offset as i32;
            for cell in content.display_iter {
                let row = (cell.point.line.0 + offset) as usize;
                let Some((text, runs)) = rows.get_mut(row) else { continue };
                if cell.flags.contains(Flags::WIDE_CHAR_SPACER) {
                    continue;
                }
                let (mut fg, mut bg) = (cell.fg, cell.bg);
                if cell.flags.contains(Flags::INVERSE) {
                    std::mem::swap(&mut fg, &mut bg);
                }
                let at_cursor = cell.point == cursor;
                let ch = if cell.c == '\0' { ' ' } else { cell.c };
                let start = text.len();
                text.push(ch);
                let len = text.len() - start;
                let background = if at_cursor {
                    Some(rgb(0x9da7b3).into())
                } else if bg == Color::Named(NamedColor::Background) {
                    None
                } else {
                    Some(color(bg))
                };
                let mut f = base.clone();
                if cell.flags.contains(Flags::BOLD) {
                    f.weight = gpui::FontWeight::BOLD;
                }
                let run = TextRun { len, font: f, color: color(fg), background_color: background, underline: None, strikethrough: None };
                match runs.last_mut() {
                    Some(last) if last.color == run.color && last.background_color == run.background_color && last.font == run.font => last.len += len,
                    _ => runs.push(run),
                }
            }
        }
        let this = cx.entity();
        div()
            .id("terminal")
            .track_focus(&self.focus)
            .on_key_down(cx.listener(Self::on_key))
            .size_full()
            .relative()
            .overflow_hidden()
            .bg(rgb(0x15171b))
            .text_size(px(FONT_SIZE))
            .line_height(px(LINE_HEIGHT))
            .font_family("Menlo")
            .child(
                canvas(move |bounds, _, cx| this.update(cx, |pane, cx| if pane.fit(bounds) { cx.notify() }), |_, _, _, _| {})
                    .absolute()
                    .size_full(),
            )
            .child(div().absolute().top_0().left_0().size_full().overflow_hidden().children(rows.into_iter().map(|(text, runs)| {
                div().h(px(LINE_HEIGHT)).whitespace_nowrap().child(StyledText::new(SharedString::from(text)).with_runs(runs))
            })))
    }
}
