//! A thin mod layer of our own, to compare with gpui-shell (question 2).
//!
//! The whole layer is: QuickJS (rquickjs) evaluates `mod/main.js`, which
//! defines `render(data)`; the host passes data as JSON and gets back a plain
//! element tree as JSON, which `tree.rs` turns into GPUI elements. Reload polls
//! the file; a file that fails to evaluate or render keeps the last good tree
//! and writes `main.js.error`. Data is fifteen synthetic sessions changing every
//! `THIN_INTERVAL_MS` (default 16), so it needs no core.

mod tree;

use std::path::PathBuf;
use std::time::{Duration, Instant, SystemTime};

use gpui::{App, AppContext, Bounds, Context, IntoElement, ParentElement, Render, Styled, Window, WindowBounds, WindowOptions, canvas, div, px, size};
use rquickjs::{Context as JsContext, Function, Runtime};
use serde_json::{Value, json};

struct Engine {
    _rt: Runtime,
    ctx: JsContext,
}

impl Engine {
    /// Evaluates a mod's source in a fresh context; the caller keeps the old one on error.
    fn load(src: &str) -> Result<Engine, String> {
        let rt = Runtime::new().map_err(|e| e.to_string())?;
        let ctx = JsContext::full(&rt).map_err(|e| e.to_string())?;
        ctx.with(|ctx| -> Result<(), String> {
            ctx.eval::<(), _>(src).map_err(|e| js_error(&ctx, e))?;
            ctx.eval::<(), _>("globalThis.__render = (d) => JSON.stringify(render(JSON.parse(d)));")
                .map_err(|e| js_error(&ctx, e))
        })?;
        Ok(Engine { _rt: rt, ctx })
    }

    fn render(&self, data: &str) -> Result<Value, String> {
        self.ctx.with(|ctx| {
            let f: Function = ctx.globals().get("__render").map_err(|e| js_error(&ctx, e))?;
            let out: String = f.call((data,)).map_err(|e| js_error(&ctx, e))?;
            serde_json::from_str(&out).map_err(|e| e.to_string())
        })
    }
}

fn js_error(ctx: &rquickjs::Ctx<'_>, e: rquickjs::Error) -> String {
    if matches!(e, rquickjs::Error::Exception) {
        let ex = ctx.catch();
        if let Some(obj) = ex.as_object() {
            let msg: String = obj.get("message").unwrap_or_default();
            let stack: String = obj.get("stack").unwrap_or_default();
            return format!("{msg}\n{stack}");
        }
        return format!("{ex:?}");
    }
    e.to_string()
}

struct ThinView {
    engine: Option<Engine>,
    path: PathBuf,
    stamp: Option<SystemTime>,
    last_good: Value,
    error: Option<String>,
    data: Vec<Value>,
    tick: u64,
    cpu: Vec<Duration>,
    js: Vec<Duration>,
    begun: Option<Instant>,
}

impl ThinView {
    fn reload_if_changed(&mut self) -> bool {
        let stamp = std::fs::metadata(&self.path).and_then(|m| m.modified()).ok();
        if stamp == self.stamp {
            return false;
        }
        self.stamp = stamp;
        let err_path = self.path.with_extension("js.error");
        match std::fs::read_to_string(&self.path).map_err(|e| e.to_string()).and_then(|s| Engine::load(&s)) {
            Ok(engine) => {
                self.engine = Some(engine);
                self.error = None;
                let _ = std::fs::remove_file(&err_path);
                println!("thin-reload ok");
            }
            Err(e) => {
                let _ = std::fs::write(&err_path, &e);
                println!("thin-reload error: {}", e.lines().next().unwrap_or(""));
                self.error = Some(e);
            }
        }
        true
    }

    fn step_data(&mut self) {
        self.tick += 1;
        let n = self.tick;
        for (i, s) in self.data.iter_mut().enumerate() {
            s["costUsd"] = json!(n as f64 * 0.0013 * ((i % 5) as f64 + 1.0));
            s["lastLine"] = json!(format!("turn {n}: editing src/file_{}.rs", (n as usize + i) % 40));
            if (n as usize * 7 + i * 13) % 23 == 0 {
                s["status"] = json!(["working", "blocked", "idle", "done"][(n as usize + i * 3) % 4]);
            }
        }
    }
}

impl Render for ThinView {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.begun = Some(Instant::now());
        let t = Instant::now();
        if let Some(engine) = &self.engine {
            let data = json!({ "sessions": self.data }).to_string();
            match engine.render(&data) {
                Ok(tree) => self.last_good = tree,
                Err(e) => {
                    if self.error.as_deref() != Some(e.as_str()) {
                        let _ = std::fs::write(self.path.with_extension("js.error"), &e);
                        println!("thin-render error: {}", e.lines().next().unwrap_or(""));
                    }
                    self.error = Some(e);
                }
            }
        }
        self.js.push(t.elapsed());
        let this = cx.entity();
        div()
            .size_full()
            .flex()
            .flex_col()
            .children(self.error.clone().map(|e| {
                div().bg(gpui::rgb(0x5a1e1e)).text_color(gpui::rgb(0xffffff)).p_1().child(format!("Reload failed: {}", e.lines().next().unwrap_or("")))
            }))
            .child(tree::element(&self.last_good))
            .child(
                canvas(|_, _, _| {}, move |_, _, _, cx| {
                    this.update(cx, |v, _| {
                        if let Some(b) = v.begun.take() {
                            v.cpu.push(b.elapsed());
                        }
                    })
                })
                .absolute()
                .size_0(),
            )
    }
}

fn pct(v: &[Duration], p: f64) -> f64 {
    if v.is_empty() {
        return 0.0;
    }
    let mut s: Vec<f64> = v.iter().map(|d| d.as_secs_f64() * 1000.0).collect();
    s.sort_by(|a, b| a.partial_cmp(b).unwrap());
    s[((s.len() - 1) as f64 * p).round() as usize]
}

fn main() {
    let started = Instant::now();
    let quit_after: u64 = std::env::var("SPIKE_QUIT_AFTER_MS").ok().and_then(|v| v.parse().ok()).unwrap_or(8000);
    let interval: u64 = std::env::var("THIN_INTERVAL_MS").ok().and_then(|v| v.parse().ok()).unwrap_or(16);
    let path = std::env::var_os("THIN_MOD").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(concat!(env!("CARGO_MANIFEST_DIR"), "/mod/main.js")));
    gpui_platform::application().run(move |cx: &mut App| {
        let data = (0..15)
            .map(|i| {
                let agent = ["claude", "codex", "shell"][i % 3];
                let status = ["working", "blocked", "idle", "done"][i % 4];
                json!({"id": format!("s-{i:02}"), "label": format!("session {i:02}"), "agent": agent, "status": status, "costUsd": 0.0, "lastLine": "starting"})
            })
            .collect();
        let bounds = Bounds::centered(None, size(px(820.), px(560.)), cx);
        let window = cx
            .open_window(WindowOptions { window_bounds: Some(WindowBounds::Windowed(bounds)), ..Default::default() }, |_, cx| {
                cx.new(|_| {
                    let mut v = ThinView { engine: None, path, stamp: None, last_good: json!({"el":"col"}), error: None, data, tick: 0, cpu: vec![], js: vec![], begun: None };
                    v.reload_if_changed();
                    v
                })
            })
            .expect("open window");
        cx.activate(true);
        println!("window-open-ms {}", started.elapsed().as_millis());
        cx.spawn(async move |cx| {
            let mut last_report = Instant::now();
            let mut last_poll = Instant::now();
            loop {
                cx.background_executor().timer(Duration::from_millis(interval)).await;
                let _ = window.update(cx, |v, _, cx| {
                    if last_poll.elapsed() >= Duration::from_millis(250) {
                        last_poll = Instant::now();
                        v.reload_if_changed();
                    }
                    v.step_data();
                    cx.notify();
                    if last_report.elapsed() >= Duration::from_secs(2) {
                        let secs = last_report.elapsed().as_secs_f64();
                        println!(
                            "thin frames={} fps={:.1} cpu_ms p50={:.2} p95={:.2} max={:.2} js_ms p50={:.2} p95={:.2}",
                            v.cpu.len(), v.cpu.len() as f64 / secs, pct(&v.cpu, 0.5), pct(&v.cpu, 0.95), pct(&v.cpu, 1.0), pct(&v.js, 0.5), pct(&v.js, 0.95)
                        );
                        v.cpu.clear();
                        v.js.clear();
                        last_report = Instant::now();
                    }
                });
                if started.elapsed() >= Duration::from_millis(quit_after) {
                    cx.update(|cx| cx.quit());
                    return;
                }
            }
        })
        .detach();
    });
}
