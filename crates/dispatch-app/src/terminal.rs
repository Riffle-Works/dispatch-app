//! A terminal the core holds, drawn natively and handed to mods as the
//! `Terminal` element of the `dispatch` module.
//!
//! The core owns the program and its terminal (a holder that outlives the
//! core); this view attaches with `terminal.attach` on a connection of its
//! own, feeds what the terminal prints into `alacritty_terminal`'s parser and
//! grid, and sends keys back with `terminal.input` and its size with
//! `terminal.resize`. The grid keeps scrollback, which the wheel and
//! shift-page keys move through. Detaching leaves the program running.

use std::sync::Arc;
use std::sync::mpsc;

use alacritty_terminal::event::{Event as TermEvent, EventListener};
use alacritty_terminal::grid::{Dimensions, Scroll};
use alacritty_terminal::term::cell::Flags;
use alacritty_terminal::term::{Config, Term};
use alacritty_terminal::vte::ansi::{Color, NamedColor, Processor};
use base64::Engine as _;
use core_client::{Client, CorePaths, Notification};
use futures::StreamExt;
use futures::channel::mpsc::UnboundedSender;
use gpui::{
    App, Bounds, Context, FocusHandle, Focusable, Hsla, IntoElement, KeyDownEvent, ParentElement,
    Pixels, Render, ScrollEvent, SharedString, Styled, StyledText, TextRun, Window, canvas, div,
    font, prelude::*, px, rgb,
};
use serde_json::{Value, json};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Size {
    pub cols: usize,
    pub lines: usize,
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

/// Collects what the terminal itself answers (cursor reports and the like),
/// which must go back to the program as input.
#[derive(Clone)]
struct Listener(mpsc::Sender<String>);

impl EventListener for Listener {
    fn send_event(&self, event: TermEvent) {
        if let TermEvent::PtyWrite(s) = event {
            self.0.send(s).ok();
        }
    }
}

/// What the attachment thread tells the view.
enum Msg {
    Attached { client: Arc<Client>, attach: String },
    Output { bytes: Vec<u8>, repaint: bool },
    Closed(String),
    Failed(String),
}

pub struct TerminalView {
    /// The terminal shown, by id.
    pub terminal: Option<String>,
    pub attach: Option<String>,
    client: Option<Arc<Client>>,
    term: Term<Listener>,
    replies: mpsc::Receiver<String>,
    listener: Listener,
    processor: Processor,
    pub size: Size,
    cell_width: Pixels,
    line_height: f32,
    font_size: f32,
    font_family: SharedString,
    /// The theme's terminal colours: background, text, cursor, and the
    /// ended banner's background and text.
    colors: Colors,
    focus: FocusHandle,
    /// Why it stopped: the program ended, or the attach failed.
    pub ended: Option<String>,
    pub bytes: u64,
}

impl std::fmt::Debug for TerminalView {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("TerminalView")
            .field("terminal", &self.terminal)
            .field("attach", &self.attach)
            .finish_non_exhaustive()
    }
}

/// What the theme says a terminal is drawn with.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Colors {
    pub bg: Hsla,
    pub fg: Hsla,
    pub cursor: Hsla,
    pub banner: Hsla,
    pub banner_text: Hsla,
}

impl Default for Colors {
    fn default() -> Self {
        Colors {
            bg: rgb(0x0012_1824).into(),
            fg: rgb(0x00dc_e0e9).into(),
            cursor: rgb(0x008f_a6ff).into(),
            banner: rgb(0x0028_3044).into(),
            banner_text: rgb(0x00c3_c8d4).into(),
        }
    }
}

impl TerminalView {
    /// Draws with the theme's colours from now on.
    pub fn set_colors(&mut self, colors: Colors, cx: &mut Context<Self>) {
        if self.colors != colors {
            self.colors = colors;
            cx.notify();
        }
    }

    /// A cell's colour: the theme's for the default text and background.
    fn paint(&self, c: Color) -> Hsla {
        match c {
            Color::Named(NamedColor::Foreground) => self.colors.fg,
            Color::Named(NamedColor::Background) => self.colors.bg,
            c => color(c),
        }
    }

    pub fn new(
        font_family: &str,
        font_size: f32,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> TerminalView {
        let (tx, replies) = mpsc::channel();
        let listener = Listener(tx);
        let size = Size {
            cols: 80,
            lines: 24,
        };
        let family = SharedString::from(font_family.to_owned());
        let font_id = window.text_system().resolve_font(&font(family.clone()));
        let cell_width = window
            .text_system()
            .advance(font_id, px(font_size), 'm')
            .map_or(px(font_size * 0.6), |s| s.width);
        TerminalView {
            terminal: None,
            attach: None,
            client: None,
            term: Term::new(Config::default(), &size, listener.clone()),
            replies,
            listener,
            processor: Processor::new(),
            size,
            cell_width,
            line_height: (font_size * 1.3).round(),
            font_size,
            font_family: family,
            colors: Colors::default(),
            focus: cx.focus_handle(),
            ended: None,
            bytes: 0,
        }
    }

    /// Shows `terminal`, detaching from the one shown before.
    pub fn show(&mut self, terminal: Option<String>, cx: &mut Context<Self>) {
        if terminal == self.terminal {
            return;
        }
        self.detach(cx);
        self.term = Term::new(Config::default(), &self.size, self.listener.clone());
        self.ended = None;
        self.bytes = 0;
        self.terminal.clone_from(&terminal);
        let Some(id) = terminal else { return };
        let (tx, mut rx) = futures::channel::mpsc::unbounded();
        let size = self.size;
        std::thread::Builder::new()
            .name(format!("attach-{id}"))
            .spawn(move || follow(&id, size, &tx))
            .ok();
        let shown = self.terminal.clone();
        cx.spawn(async move |this, cx| {
            while let Some(msg) = rx.next().await {
                let alive = this.update(cx, |v, cx| {
                    if v.terminal == shown {
                        v.receive(msg, cx);
                    }
                });
                if alive.is_err() {
                    return;
                }
            }
        })
        .detach();
        cx.notify();
    }

    fn receive(&mut self, msg: Msg, cx: &mut Context<Self>) {
        match msg {
            Msg::Attached { client, attach } => {
                // The pane may have been sized while the attach was on its way.
                let size = self.size;
                let (c, a) = (client.clone(), attach.clone());
                cx.background_executor()
                    .spawn(async move {
                        c.call(
                            "terminal.resize",
                            &json!({ "attach": a, "cols": size.cols, "rows": size.lines }),
                        )
                        .ok()
                    })
                    .detach();
                self.client = Some(client);
                self.attach = Some(attach);
            }
            Msg::Output { bytes, repaint } => {
                if repaint {
                    self.term = Term::new(Config::default(), &self.size, self.listener.clone());
                }
                self.bytes += bytes.len() as u64;
                self.processor.advance(&mut self.term, &bytes);
                let replies: Vec<String> = self.replies.try_iter().collect();
                for r in replies {
                    self.send_input(r.into_bytes(), cx);
                }
            }
            Msg::Closed(reason) => {
                self.ended = Some(reason);
                self.attach = None;
            }
            Msg::Failed(e) => self.ended = Some(e),
        }
        cx.notify();
    }

    fn detach(&mut self, cx: &mut Context<Self>) {
        if let (Some(client), Some(attach)) = (self.client.take(), self.attach.take()) {
            cx.background_executor()
                .spawn(async move {
                    client
                        .call("terminal.detach", &json!({ "attach": attach }))
                        .ok()
                })
                .detach();
        }
    }

    /// Sends bytes to the program, off the main thread.
    fn send_input(&self, bytes: Vec<u8>, cx: &mut Context<Self>) {
        let (Some(client), Some(attach)) = (self.client.clone(), self.attach.clone()) else {
            return;
        };
        let data = base64::engine::general_purpose::STANDARD.encode(bytes);
        cx.background_executor()
            .spawn(async move {
                client
                    .call("terminal.input", &json!({ "attach": attach, "data": data }))
                    .ok()
            })
            .detach();
    }

    /// Types text as if from the keyboard.
    pub fn type_text(&self, text: &str, cx: &mut Context<Self>) {
        self.send_input(text.as_bytes().to_vec(), cx);
    }

    /// The visible screen as plain text, for checks that cannot look at pixels.
    pub fn screen_text(&self) -> String {
        let content = self.term.renderable_content();
        let offset = content.display_offset;
        let mut rows = vec![String::new(); self.size.lines];
        for cell in content.display_iter {
            let Ok(row) = usize::try_from(cell.point.line.0 + i32::try_from(offset).unwrap_or(0))
            else {
                continue;
            };
            if let Some(r) = rows.get_mut(row)
                && !cell.flags.contains(Flags::WIDE_CHAR_SPACER)
            {
                r.push(if cell.c == '\0' { ' ' } else { cell.c });
            }
        }
        rows.iter()
            .map(|r| r.trim_end())
            .collect::<Vec<_>>()
            .join("\n")
            .trim_end()
            .to_owned()
    }

    /// How far back from the bottom the view is scrolled, in lines.
    pub fn scrolled(&self) -> usize {
        self.term.grid().display_offset()
    }

    pub fn status(&self) -> Value {
        json!({
            "terminal": self.terminal, "attach": self.attach, "cols": self.size.cols, "rows": self.size.lines,
            "ended": self.ended, "bytes": self.bytes, "scrolled": self.scrolled(),
        })
    }

    /// Fits the grid to the element's bounds and tells the core, when they changed.
    fn fit(&mut self, bounds: Bounds<Pixels>, cx: &mut Context<Self>) -> bool {
        let cols = (f32::from(bounds.size.width) / f32::from(self.cell_width))
            .floor()
            .max(2.0);
        let lines = (f32::from(bounds.size.height) / self.line_height)
            .floor()
            .max(1.0);
        let size = Size {
            cols: to_count(cols),
            lines: to_count(lines),
        };
        if size == self.size {
            return false;
        }
        self.size = size;
        self.term.resize(size);
        if let (Some(client), Some(attach)) = (self.client.clone(), self.attach.clone()) {
            cx.background_executor()
                .spawn(async move {
                    client
                        .call(
                            "terminal.resize",
                            &json!({ "attach": attach, "cols": size.cols, "rows": size.lines }),
                        )
                        .ok()
                })
                .detach();
        }
        true
    }

    pub fn scroll(&mut self, lines: i32, cx: &mut Context<Self>) {
        self.term.scroll_display(Scroll::Delta(lines));
        cx.notify();
    }

    fn on_key(&mut self, ev: &KeyDownEvent, _window: &mut Window, cx: &mut Context<Self>) {
        let k = &ev.keystroke;
        if k.modifiers.platform {
            if k.key == "v"
                && let Some(text) = cx.read_from_clipboard().and_then(|c| c.text())
            {
                self.type_text(&text, cx);
                cx.stop_propagation();
            }
            return;
        }
        if k.modifiers.shift && (k.key == "pageup" || k.key == "pagedown") {
            let page = i32::try_from(self.size.lines).unwrap_or(24);
            self.scroll(if k.key == "pageup" { page } else { -page }, cx);
            cx.stop_propagation();
            return;
        }
        if let Some(bytes) = key_bytes(ev) {
            // Typing returns to the bottom, as every terminal does.
            self.term.scroll_display(Scroll::Bottom);
            self.send_input(bytes, cx);
            cx.stop_propagation();
        }
    }

    fn on_wheel(&mut self, ev: &ScrollEvent, _window: &mut Window, cx: &mut Context<Self>) {
        let dy = f32::from(ev.delta.pixel_delta(px(self.line_height)).y) / self.line_height;
        let lines = dy.round();
        if lines.abs() >= 1.0 {
            self.scroll(
                if lines > 0.0 {
                    to_count(lines).try_into().unwrap_or(1)
                } else {
                    -to_count(-lines).try_into().unwrap_or(1)
                },
                cx,
            );
        }
    }
}

impl Drop for TerminalView {
    fn drop(&mut self) {
        if let (Some(client), Some(attach)) = (self.client.take(), self.attach.take()) {
            std::thread::spawn(move || {
                client
                    .call("terminal.detach", &json!({ "attach": attach }))
                    .ok()
            });
        }
    }
}

/// A non-negative whole float as a count.
fn to_count(x: f32) -> usize {
    format!("{:.0}", x.max(0.0)).parse().unwrap_or(0)
}

/// Attaches on a connection of its own and forwards what the core sends.
fn follow(terminal: &str, size: Size, tx: &UnboundedSender<Msg>) {
    let client = match Client::connect(&CorePaths::from_env()) {
        Ok(c) => Arc::new(c),
        Err(e) => {
            tx.unbounded_send(Msg::Failed(format!("cannot reach the core: {e}")))
                .ok();
            return;
        }
    };
    let Some(notes) = client.take_notifications() else {
        return;
    };
    let attached = client.call(
        "terminal.attach",
        &json!({ "terminal": terminal, "cols": size.cols, "rows": size.lines }),
    );
    let attach = match attached {
        Ok(v) => v["attach"].as_str().unwrap_or("").to_owned(),
        Err(e) => {
            tx.unbounded_send(Msg::Failed(e.to_string())).ok();
            return;
        }
    };
    if tx
        .unbounded_send(Msg::Attached {
            client: client.clone(),
            attach: attach.clone(),
        })
        .is_err()
    {
        return;
    }
    for note in notes {
        let Notification::Other { method, params } = note else {
            continue;
        };
        if params["attach"] != attach.as_str() {
            continue;
        }
        let msg = match method.as_str() {
            "terminal.output" => Msg::Output {
                bytes: base64::engine::general_purpose::STANDARD
                    .decode(params["data"].as_str().unwrap_or(""))
                    .unwrap_or_default(),
                repaint: params["repaint"] == true,
            },
            "terminal.closed" => {
                let why = match params["reason"].as_str() {
                    Some("ended") => {
                        format!("The program ended (exit code {}).", params["exitCode"])
                    }
                    _ => "Detached.".to_owned(),
                };
                tx.unbounded_send(Msg::Closed(why)).ok();
                return;
            }
            _ => continue,
        };
        if tx.unbounded_send(msg).is_err() {
            return;
        }
    }
}

/// What a key press sends to a program in a terminal.
pub fn key_bytes(ev: &KeyDownEvent) -> Option<Vec<u8>> {
    let k = &ev.keystroke;
    if k.modifiers.control && k.key.len() == 1 {
        let c = k.key.as_bytes()[0].to_ascii_lowercase();
        if c.is_ascii_lowercase() {
            return Some(vec![c - b'a' + 1]);
        }
    }
    let alt = k.modifiers.alt;
    let fixed: &[u8] = match k.key.as_str() {
        "enter" => b"\r",
        "backspace" => b"\x7f",
        "tab" if k.modifiers.shift => b"\x1b[Z",
        "tab" => b"\t",
        "escape" => b"\x1b",
        "up" => b"\x1b[A",
        "down" => b"\x1b[B",
        "right" => b"\x1b[C",
        "left" => b"\x1b[D",
        "home" => b"\x1b[H",
        "end" => b"\x1b[F",
        "pageup" => b"\x1b[5~",
        "pagedown" => b"\x1b[6~",
        "delete" => b"\x1b[3~",
        "space" => b" ",
        _ => {
            let text = k.key_char.as_ref()?;
            let mut out = Vec::new();
            if alt {
                out.push(0x1b);
            }
            out.extend_from_slice(text.as_bytes());
            return Some(out);
        }
    };
    Some(fixed.to_vec())
}

/// The sixteen ANSI colours, in the shipped themes' hues, for the dark
/// terminal both themes draw: the one place colours are not theme tokens.
/// The default text, background and cursor are the theme's.
fn named(c: NamedColor) -> u32 {
    match c {
        NamedColor::Black => 0x0028_3044,
        NamedColor::Red => 0x00e5_645e,
        NamedColor::Green => 0x0086_c08f,
        NamedColor::Yellow => 0x00f2_b544,
        NamedColor::Blue => 0x008f_a6ff,
        NamedColor::Magenta => 0x00c4_9bf2,
        NamedColor::Cyan => 0x004f_b3a9,
        NamedColor::White => 0x00c3_c8d4,
        NamedColor::BrightBlack => 0x006a_7590,
        NamedColor::BrightRed => 0x00f0_7b75,
        NamedColor::BrightGreen => 0x00a3_d4ab,
        NamedColor::BrightYellow => 0x00f7_cb72,
        NamedColor::BrightBlue => 0x00b0_c0ff,
        NamedColor::BrightMagenta => 0x00d8_bbf7,
        NamedColor::BrightCyan => 0x007d_ccc3,
        NamedColor::BrightWhite => 0x00f4_f6f9,
        NamedColor::Background => 0x0012_1824,
        _ => 0x00dc_e0e9,
    }
}

fn indexed(i: u8) -> u32 {
    const NAMED: [NamedColor; 16] = [
        NamedColor::Black,
        NamedColor::Red,
        NamedColor::Green,
        NamedColor::Yellow,
        NamedColor::Blue,
        NamedColor::Magenta,
        NamedColor::Cyan,
        NamedColor::White,
        NamedColor::BrightBlack,
        NamedColor::BrightRed,
        NamedColor::BrightGreen,
        NamedColor::BrightYellow,
        NamedColor::BrightBlue,
        NamedColor::BrightMagenta,
        NamedColor::BrightCyan,
        NamedColor::BrightWhite,
    ];
    match i {
        0..=15 => named(NAMED[usize::from(i)]),
        16..=231 => {
            let i = i - 16;
            let s = |v: u8| if v == 0 { 0 } else { 55 + u32::from(v) * 40 };
            (s(i / 36) << 16) | (s((i / 6) % 6) << 8) | s(i % 6)
        }
        _ => {
            let g = 8 + (u32::from(i) - 232) * 10;
            (g << 16) | (g << 8) | g
        }
    }
}

fn color(c: Color) -> Hsla {
    rgb(match c {
        Color::Named(n) => named(n),
        Color::Spec(s) => (u32::from(s.r) << 16) | (u32::from(s.g) << 8) | u32::from(s.b),
        Color::Indexed(i) => indexed(i),
    })
    .into()
}

impl TerminalView {
    /// The visible grid as one line of coloured runs per row.
    fn rows(&self) -> Vec<(String, Vec<TextRun>)> {
        let base = font(self.font_family.clone());
        let mut rows: Vec<(String, Vec<TextRun>)> = vec![(String::new(), vec![]); self.size.lines];
        {
            let content = self.term.renderable_content();
            let cursor = content.cursor.point;
            let offset = i32::try_from(content.display_offset).unwrap_or(0);
            for cell in content.display_iter {
                let Ok(row) = usize::try_from(cell.point.line.0 + offset) else {
                    continue;
                };
                let Some((text, runs)) = rows.get_mut(row) else {
                    continue;
                };
                if cell.flags.contains(Flags::WIDE_CHAR_SPACER) {
                    continue;
                }
                let (mut fg, mut bg) = (cell.fg, cell.bg);
                if cell.flags.contains(Flags::INVERSE) {
                    std::mem::swap(&mut fg, &mut bg);
                }
                let at_cursor = cell.point == cursor && offset == 0 && self.ended.is_none();
                let ch = if cell.c == '\0' { ' ' } else { cell.c };
                let start = text.len();
                text.push(ch);
                let len = text.len() - start;
                let background = if at_cursor {
                    Some(self.colors.cursor)
                } else if bg == Color::Named(NamedColor::Background) {
                    None
                } else {
                    Some(self.paint(bg))
                };
                let mut f = base.clone();
                if cell.flags.contains(Flags::BOLD) {
                    f.weight = gpui::FontWeight::BOLD;
                }
                let run = TextRun {
                    len,
                    font: f,
                    color: if at_cursor {
                        self.colors.bg
                    } else {
                        self.paint(fg)
                    },
                    background_color: background,
                    underline: None,
                    strikethrough: None,
                };
                match runs.last_mut() {
                    Some(last)
                        if last.color == run.color
                            && last.background_color == run.background_color
                            && last.font == run.font =>
                    {
                        last.len += len;
                    }
                    _ => runs.push(run),
                }
            }
        }
        rows
    }
}

impl Focusable for TerminalView {
    fn focus_handle(&self, _cx: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl Render for TerminalView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let rows = self.rows();
        let this = cx.entity();
        let line = px(self.line_height);
        div()
            .id("terminal")
            .track_focus(&self.focus)
            .on_key_down(cx.listener(Self::on_key))
            .on_scroll(cx.listener(Self::on_wheel))
            .on_mouse_down(
                gpui::MouseButton::Left,
                cx.listener(|v, _, window, cx| window.focus(&v.focus, cx)),
            )
            .size_full()
            .relative()
            .overflow_hidden()
            .bg(self.colors.bg)
            .text_size(px(self.font_size))
            .line_height(line)
            .font_family(self.font_family.clone())
            .child(
                canvas(
                    move |bounds, _, cx| {
                        this.update(cx, |v, cx| {
                            if v.fit(bounds, cx) {
                                cx.notify();
                            }
                        });
                    },
                    |_, (), _, _| {},
                )
                .absolute()
                .size_full(),
            )
            .child(
                div()
                    .absolute()
                    .top_0()
                    .left_0()
                    .size_full()
                    .overflow_hidden()
                    .children(rows.into_iter().map(move |(text, runs)| {
                        div()
                            .h(line)
                            .whitespace_nowrap()
                            .child(StyledText::new(SharedString::from(text)).with_runs(runs))
                    })),
            )
            .children(self.ended.clone().map(|why| {
                div()
                    .absolute()
                    .bottom_0()
                    .left_0()
                    .right_0()
                    .px(px(8.))
                    .py(px(4.))
                    .bg(self.colors.banner)
                    .text_color(self.colors.banner_text)
                    .child(SharedString::from(why))
            }))
    }
}
