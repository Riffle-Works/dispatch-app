//! dispatch-app spike: one window, a feed from the core and the stub, and
//! frame timing printed every two seconds.
//!
//! Environment: DISPATCH_CORE_BIN (the core binary), STUB_SOCKET (the stub's
//! socket; no sessions without it), SPIKE_QUIT_AFTER_MS (quit by itself).

mod feed;
mod frames;
mod list_view;
mod model;

use std::cell::RefCell;
use std::path::PathBuf;
use std::rc::Rc;
use std::time::{Duration, Instant};

use futures::StreamExt;
use gpui::{App, AppContext, Bounds, Context, Entity, IntoElement, ParentElement, Render, Styled, Window, WindowBounds, WindowOptions, canvas, div, px, rgb, size};

use feed::{Connect, Source};
use frames::Frames;
use list_view::ListView;
use model::Model;

struct Root {
    list: Entity<ListView>,
    frames: Rc<RefCell<Frames>>,
}

impl Render for Root {
    fn render(&mut self, _window: &mut Window, _cx: &mut Context<Self>) -> impl IntoElement {
        self.frames.borrow_mut().begin();
        let frames = self.frames.clone();
        div()
            .size_full()
            .bg(rgb(0x1b1d22))
            .text_color(rgb(0xd6d9df))
            .child(self.list.clone())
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
        let list = cx.new(|_| ListView { model: model.clone() });
        let f = frames.clone();
        let window = cx
            .open_window(
                WindowOptions { window_bounds: Some(WindowBounds::Windowed(bounds)), ..Default::default() },
                |_, cx| cx.new(|_| Root { list, frames: f }),
            )
            .expect("open window");
        cx.activate(true);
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
                });
                fr.borrow_mut().events += n;
                if changed {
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
