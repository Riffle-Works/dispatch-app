//! Question 1, variant A: an empty window on Zed's published `gpui` crate.
//!
//! Prints when the process started, when the first frame was drawn, and quits
//! by itself after `SPIKE_QUIT_AFTER_MS` (default 3000) so a script can check
//! that it opens and closes cleanly without a person at the screen.

use std::time::{Duration, Instant};

use gpui::{
    App, Application, Bounds, Context, Window, WindowBounds, WindowOptions, div, prelude::*, px,
    rgb, size,
};

struct Empty {
    started: Instant,
    frames: u64,
}

impl Render for Empty {
    fn render(&mut self, _window: &mut Window, _cx: &mut Context<Self>) -> impl IntoElement {
        self.frames += 1;
        if self.frames == 1 {
            println!("first-frame-ms {}", self.started.elapsed().as_millis());
        }
        div()
            .size_full()
            .bg(rgb(0x1b1d22))
            .text_color(rgb(0xd6d9df))
            .flex()
            .items_center()
            .justify_center()
            .child("dispatch-app spike: gpui 0.2.2")
    }
}

fn main() {
    let started = Instant::now();
    let quit_after = std::env::var("SPIKE_QUIT_AFTER_MS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(3000u64);
    Application::new().run(move |cx: &mut App| {
        let bounds = Bounds::centered(None, size(px(640.), px(400.)), cx);
        cx.open_window(
            WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                ..Default::default()
            },
            |_, cx| cx.new(|_| Empty { started, frames: 0 }),
        )
        .expect("open window");
        cx.activate(true);
        println!("window-open-ms {}", started.elapsed().as_millis());
        cx.spawn(async move |cx| {
            cx.background_executor()
                .timer(Duration::from_millis(quit_after))
                .await;
            println!("quitting-ms {}", started.elapsed().as_millis());
            cx.update(|cx| cx.quit()).ok();
        })
        .detach();
    });
    println!("exited-cleanly-ms {}", started.elapsed().as_millis());
}
