//! dispatch-app spike: one window, a feed from the core and the stub, and
//! frame timing printed every two seconds.
//!
//! Environment: DISPATCH_CORE_BIN (the core binary), STUB_SOCKET (the stub's
//! socket; no sessions without it), SPIKE_QUIT_AFTER_MS (quit by itself).

mod feed;
mod frames;
mod list_view;
mod model;
mod mods;
mod terminal;

use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::time::{Duration, Instant};

use futures::StreamExt;
use gpui::{AnyView, App, AppContext, Bounds, Context, IntoElement, ParentElement, Render, Styled, Window, WindowBounds, WindowOptions, canvas, div, px, rgb, size};

use feed::{Connect, Source};
use frames::Frames;
use list_view::ListView;
use model::Model;

struct Root {
    started: Instant,
    first: bool,
    panel: AnyView,
    terminal: Option<gpui::Entity<terminal::TerminalPane>>,
    frames: Rc<RefCell<Frames>>,
}

impl Render for Root {
    fn render(&mut self, _window: &mut Window, _cx: &mut Context<Self>) -> impl IntoElement {
        self.frames.borrow_mut().begin();
        if self.first {
            self.first = false;
            println!("first-frame-ms {}", self.started.elapsed().as_millis());
        }
        let frames = self.frames.clone();
        div()
            .size_full()
            .bg(rgb(0x1b1d22))
            .text_color(rgb(0xd6d9df))
            .flex()
            .child(div().flex_1().min_w_0().h_full().overflow_hidden().child(self.panel.clone()))
            .children(self.terminal.clone().map(|t| div().flex_1().min_w_0().h_full().overflow_hidden().child(t)))
            .child(canvas(|_, _, _| {}, move |_, _, _, _| frames.borrow_mut().end()).absolute().size_0())
    }
}

fn main() {
    let started = Instant::now();
    let quit_after: Option<u64> = std::env::var("SPIKE_QUIT_AFTER_MS").ok().and_then(|v| v.parse().ok());
    let core_bin = PathBuf::from(std::env::var("DISPATCH_CORE_BIN").unwrap_or_else(|_| "dispatch-core".into()));
    let stub = std::env::var_os("STUB_SOCKET").map(PathBuf::from);

    gpui_platform::application().run(move |cx: &mut App| {
        let model = cx.new(|_| Model::default());
        let frames = Rc::new(RefCell::new(Frames::default()));
        let (tx, mut rx) = futures::channel::mpsc::unbounded();
        feed::follow(Source::Core, Connect::Start(core_bin), tx.clone());
        if let Some(path) = stub {
            feed::follow(Source::Stub, Connect::Socket(path), tx);
        }

        let bounds = Bounds::centered(None, size(px(820.), px(560.)), cx);
        let host = match mods::Host::new(cx) {
            Ok(h) => {
                if let Err(e) = mods::write_app_folder(&mods::app_home(), &h.runtime) {
                    eprintln!("app folder: {e}");
                }
                Some(Rc::new(RefCell::new(h)))
            }
            Err(e) => {
                eprintln!("mod runtime failed, mods are off: {e:#}");
                None
            }
        };
        let native = std::env::var_os("SPIKE_NATIVE").is_some();
        let f = frames.clone();
        let (h, m) = (host.clone(), model.clone());
        let window = cx
            .open_window(
                WindowOptions { window_bounds: Some(WindowBounds::Windowed(bounds)), ..Default::default() },
                move |window, cx| {
                    let t = Instant::now();
                    let panel: AnyView = match (&h, native) {
                        (Some(h), false) => match h.borrow_mut().mount("sessions", window, cx) {
                            Ok(root) => root.into(),
                            Err(e) => {
                                eprintln!("mod sessions failed to load: {e:#}");
                                cx.new(|_| ListView { model: m.clone() }).into()
                            }
                        },
                        _ => cx.new(|_| ListView { model: m.clone() }).into(),
                    };
                    println!("panel-mount-ms {} native={native}", t.elapsed().as_millis());
                    let terminal = std::env::var_os("SPIKE_NO_TERMINAL").is_none().then(|| {
                        cx.new(|cx| terminal::TerminalPane::new(window, cx).expect("terminal"))
                    });
                    cx.new(|_| Root { started, first: true, panel, terminal, frames: f })
                },
            )
            .expect("open window");
        cx.activate(true);
        if let Some(h) = host.clone() {
            let _ = window.update(cx, |_, window, cx| {
                cx.spawn_in(window, async move |_, cx| {
                    let mut last = None;
                    loop {
                        cx.background_executor().timer(Duration::from_millis(300)).await;
                        let ok = cx.update(|window, cx| {
                            h.borrow().check_errors("sessions", &mut last, window, cx);
                        });
                        if ok.is_err() {
                            return;
                        }
                    }
                })
                .detach();
            });
        }
        if std::env::var_os("SPIKE_TERM_SCRIPT").is_some() {
            let _ = window.update(cx, |_, window, cx| {
                cx.spawn_in(window, async move |root, cx| {
                    let ex = cx.background_executor().clone();
                    let wait = move |ms| ex.timer(Duration::from_millis(ms));
                    wait(1500).await;
                    let Ok(Some(t)) = root.update(cx, |root, _| root.terminal.clone()) else { return };
                    // Through the window's key dispatch, as a person's keys would come.
                    let _ = cx.update(|window, cx| {
                        window.focus(&gpui::Focusable::focus_handle(t.read(cx), cx), cx);
                        for k in "echo typed-through-keys".chars() {
                            let key = if k == ' ' { "space".to_string() } else { k.to_string() };
                            let stroke = gpui::Keystroke { modifiers: Default::default(), key, key_char: Some(k.to_string()) };
                            window.dispatch_keystroke(stroke, cx);
                        }
                        let enter = gpui::Keystroke { modifiers: Default::default(), key: "enter".into(), key_char: None };
                        window.dispatch_keystroke(enter, cx);
                        t.read(cx).type_text("printf '\\033[31mred\\033[0m \\033[42;30mgreen-bg\\033[0m\\n'; stty size\r");
                    });
                    wait(1500).await;
                    let _ = root.update_in(cx, |_, window, _| window.resize(gpui::size(px(1200.), px(700.))));
                    wait(1000).await;
                    let _ = root.update_in(cx, |root, _, cx| {
                        if let Some(t) = &root.terminal {
                            t.read(cx).type_text("stty size\r");
                        }
                    });
                    wait(1000).await;
                    let _ = root.update_in(cx, |root, _, cx| {
                        if let Some(t) = &root.terminal {
                            let t = t.read(cx);
                            println!("terminal-grid {:?} redraws={}", t.grid_size(), t.redraws);
                            println!("terminal-screen-begin\n{}\nterminal-screen-end", t.screen_text());
                        }
                    });
                })
                .detach();
            });
        }
        println!("window-open-ms {}", started.elapsed().as_millis());

        // Apply every message waiting, then redraw once: events coalesce per frame.
        let m = model.clone();
        let fr = frames.clone();
        cx.spawn(async move |cx| {
            while let Some(first) = rx.next().await {
                let mut changed = false;
                let mut n = 0u64;
                let _ = m.update(cx, |model, _| {
                    changed |= model.apply(first);
                    n += 1;
                    while let Ok(msg) = rx.try_recv() {
                        changed |= model.apply(msg);
                        n += 1;
                    }
                    if changed {
                        mods::publish(model);
                    }
                });
                fr.borrow_mut().events += n;
                if changed {
                    if let Some(h) = &host {
                        let h = h.clone();
                        cx.update(|cx| h.borrow().refresh_all(cx));
                    }
                    let _ = window.update(cx, |_, _, cx| cx.notify());
                }
            }
        })
        .detach();

        let fr = frames.clone();
        cx.spawn(async move |cx| {
            let every = Duration::from_secs(2);
            loop {
                cx.background_executor().timer(every).await;
                println!("{}", fr.borrow_mut().report("frames", every));
                if quit_after.is_some_and(|q| started.elapsed() >= Duration::from_millis(q)) {
                    println!("quitting-ms {}", started.elapsed().as_millis());
                    cx.update(|cx| cx.quit());
                    return;
                }
            }
        })
        .detach();
    });
}
