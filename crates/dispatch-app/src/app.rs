//! Starting the window: write the app folder, start the mod runtime with the
//! `dispatch` module, follow the core, open the window, and serve the control
//! socket that `dispatch-app status` and friends talk to.

use std::path::PathBuf;
use std::rc::Rc;
use std::time::Duration;

use app_core::{AppHome, shipped};
use core_client::CorePaths;
use futures::StreamExt;
use futures::channel::mpsc::unbounded;
use gpui::{
    AnyWindowHandle, App, AppContext, Bounds, Entity, Focusable, TitlebarOptions, Window,
    WindowBounds, WindowOptions, px, size,
};
use gpui_shell::{Capabilities, ShellRoot, ShellRuntime};
use model::FeedMsg;
use serde_json::{Value, json};

use crate::api::{self, Shared};
use crate::control::{self, Request};
use crate::frame::Frame;
use crate::mods::Mods;
use crate::sound;

/// How often the app folder's files are looked at.
const POLL: Duration = Duration::from_millis(300);
/// When the app first looks for a newer Dispatch, and how often after.
const FIRST_UPDATE_CHECK: Duration = Duration::from_secs(5);
const UPDATE_CHECKS: Duration = Duration::from_hours(6);

/// Runs the window until it closes.
pub fn run() -> anyhow::Result<()> {
    let home = AppHome::from_env();
    // Asked before anything is created at the new defaults.
    let notices: Vec<String> = [home.moved_notice(), CorePaths::from_env().moved_notice()]
        .into_iter()
        .flatten()
        .collect();
    for line in &notices {
        eprintln!("dispatch-app: {line}");
    }
    std::fs::create_dir_all(&home.root)?;
    if control::reachable(&home.socket()) {
        anyhow::bail!(
            "dispatch-app already runs for {} (`dispatch-app status`)",
            home.root.display()
        );
    }
    let report = shipped::install(&home)?;
    for (from, to) in &report.kept {
        eprintln!("kept your edit to {} as {}", from.display(), to.display());
    }
    let (requests_tx, requests_rx) = unbounded::<Request>();
    let server = control::serve(&home.socket(), requests_tx)?;

    gpui_platform::application()
        .with_assets(crate::assets::Assets::new(&home))
        .run(move |cx: &mut App| {
            if let Err(e) = start(&home, requests_rx, notices, cx) {
                eprintln!("dispatch-app: {e:#}");
                cx.quit();
            }
        });
    drop(server);
    Ok(())
}

fn start(
    home: &AppHome,
    requests: futures::channel::mpsc::UnboundedReceiver<Request>,
    notices: Vec<String>,
    cx: &mut App,
) -> anyhow::Result<()> {
    gpui_shell::init(cx);
    let shared = Rc::new(Shared::default());
    let module = api::module(&shared);
    let storage = home.state().join("storage.json");
    gpui_shell::policy::update_default(|p| {
        p.with_application("dispatch-app")
            .with_capabilities(Capabilities::new().storage(true).clipboard_write(true))
            .with_storage_path(storage)
            .with_host_module(module)
            .expect("the `dispatch` module's declarations match its functions")
    });
    register_fonts(cx);
    let runtime = ShellRuntime::new(cx)?;
    // Mods live in the app folder; nothing is written into their folders.
    runtime.set_editor_files(false);
    write_types(home, &runtime);

    let (feed_tx, feed_rx) = unbounded::<FeedMsg>();
    let settings_bin = crate::frame::settings_on_disk(home)
        .and_then(|s| s.core.bin)
        .map(PathBuf::from);
    let (feed, _thread) = model::follow(
        CorePaths::from_env(),
        model::find::candidates_from_env(settings_bin.as_deref()),
        move |m| feed_tx.unbounded_send(m).is_ok(),
    );
    *shared.feed.borrow_mut() = Some(feed.clone());

    let mods = Mods {
        runtime,
        home: home.clone(),
        mounted: std::collections::BTreeMap::default(),
    };
    let frame = cx.new(|cx| Frame::new(home.clone(), shared.clone(), mods, feed, cx));
    frame.update(cx, |f, _| {
        for notice in notices {
            f.notice_at_start(notice);
        }
    });
    let title = frame.read(cx).title();
    let (w, h) = window_size();
    let bounds = Bounds::centered(None, size(px(w), px(h)), cx);
    let options = WindowOptions {
        window_bounds: Some(WindowBounds::Windowed(bounds)),
        // The window draws its own title bar (`Frame::title_bar`) in the
        // theme's colours; macOS keeps only the traffic lights over it.
        titlebar: Some(TitlebarOptions {
            title: Some(title.into()),
            appears_transparent: cfg!(target_os = "macos"),
            traffic_light_position: Some(gpui::point(px(14.), px(12.))),
        }),
        ..Default::default()
    };
    let f = frame.clone();
    let window: AnyWindowHandle = cx
        .open_window(options, move |window, cx| {
            cx.new(|cx| ShellRoot::new(f.into(), window, cx))
        })?
        .into();
    cx.on_window_closed(|cx, _| cx.quit()).detach();
    cx.activate(true);

    let f = frame.clone();
    cx.update_window(window, |_, window, cx| {
        f.update(cx, |f, cx| {
            let name = f.settings.layout.clone();
            f.use_layout(&name, window, cx);
            f.publish();
            window.focus(&f.focus_handle(cx), cx);
        });
    })?;

    let f = frame.clone();
    *shared.drain.borrow_mut() = Some(Rc::new(move |cx: &mut App| {
        let f = f.clone();
        cx.update_window(window, |_, window, cx| {
            f.update(cx, |f, cx| f.drain(window, cx));
        })
        .ok();
    }));

    follow_feed(frame.clone(), feed_rx, cx);
    watch_files(frame.clone(), window, cx);
    check_for_updates(frame.clone(), window, cx);
    serve_control(frame, requests, window, cx);
    Ok(())
}

/// The feed: apply every message waiting, then refresh the mods once.
fn follow_feed(
    f: Entity<Frame>,
    mut feed_rx: futures::channel::mpsc::UnboundedReceiver<FeedMsg>,
    cx: &mut App,
) {
    cx.spawn(async move |cx| {
        while let Some(first) = feed_rx.next().await {
            let mut batch = vec![first];
            while let Ok(m) = feed_rx.try_recv() {
                batch.push(m);
            }
            cx.update(|cx| {
                f.update(cx, |f, cx| {
                    let mut change = model::Change::default();
                    for m in batch {
                        change.merge(f.apply_feed(m));
                    }
                    if let Some(path) = sound::for_change(&change, &f.settings) {
                        sound::play(&path);
                    }
                    if !change.is_empty() {
                        f.publish();
                        f.mods.refresh_all(cx);
                        cx.notify();
                    }
                });
            });
        }
    })
    .detach();
}

/// The app folder: a save applies on the next look.
fn watch_files(f: Entity<Frame>, window: AnyWindowHandle, cx: &mut App) {
    cx.spawn(async move |cx| {
        loop {
            cx.background_executor().timer(POLL).await;
            let alive = cx.update_window(window, |_, window, cx| {
                f.update(cx, |f, cx| {
                    if f.poll_files(window, cx) {
                        f.publish();
                        f.mods.refresh_all(cx);
                        cx.notify();
                    }
                });
            });
            if alive.is_err() {
                return;
            }
        }
    })
    .detach();
}

/// A newer Dispatch: looked for soon after the window opens, then every few
/// hours. A window built from source never looks (`update::enabled`).
fn check_for_updates(f: Entity<Frame>, window: AnyWindowHandle, cx: &mut App) {
    if !crate::update::enabled() {
        return;
    }
    cx.spawn(async move |cx| {
        let mut wait = FIRST_UPDATE_CHECK;
        loop {
            cx.background_executor().timer(wait).await;
            wait = UPDATE_CHECKS;
            let alive = cx.update_window(window, |_, _, cx| {
                f.update(cx, |f, cx| f.check_update(false, cx));
            });
            if alive.is_err() {
                return;
            }
        }
    })
    .detach();
}

/// The control socket's requests, each handled in the window.
fn serve_control(
    f: Entity<Frame>,
    mut requests: futures::channel::mpsc::UnboundedReceiver<Request>,
    window: AnyWindowHandle,
    cx: &mut App,
) {
    cx.spawn(async move |cx| {
        while let Some(req) = requests.next().await {
            let f = f.clone();
            let reply = req.reply.clone();
            let handled = cx.update_window(window, |_, window, cx| handle(&f, req, window, cx));
            if handled.is_err() {
                reply
                    .send(json!({"ok": false, "error": "the window is gone"}))
                    .ok();
                return;
            }
        }
    })
    .detach();
}

/// Answers one control request. Most answer at once; `check` answers after
/// the mod has been drawn, and `run` of a core method when the core answers.
fn handle(frame: &Entity<Frame>, req: Request, window: &mut Window, cx: &mut App) {
    let reply = req.reply;
    let ok = |v: Value| json!({"ok": true, "result": v});
    let err = |e: String| json!({"ok": false, "error": e});
    let op = req.body["op"].as_str().unwrap_or("").to_owned();
    match op.as_str() {
        "status" => {
            let v = frame.read(cx).status(window, cx);
            reply.send(ok(v)).ok();
        }
        "run" => {
            let name = req.body["command"].as_str().unwrap_or("");
            let args = req.body.get("args").cloned().unwrap_or(Value::Null);
            match app_core::commands::parse(name, &args) {
                Err(e) => {
                    reply.send(err(e)).ok();
                }
                Ok(app_core::commands::Invocation::Core { method, params }) => {
                    let client = frame.read(cx).feed.client();
                    cx.background_executor()
                        .spawn(async move {
                            let answer = match client {
                                None => err("no core is connected".into()),
                                Some(c) => c
                                    .call(&method, &params)
                                    .map_or_else(|e| err(e.to_string()), ok),
                            };
                            reply.send(answer).ok();
                        })
                        .detach();
                }
                Ok(inv) => {
                    frame.update(cx, |f, cx| f.execute(inv, window, cx));
                    reply.send(ok(Value::Null)).ok();
                }
            }
        }
        "key" => {
            let keys = req.body["keys"].as_str().unwrap_or("");
            let strokes: Result<Vec<_>, _> = keys
                .split_whitespace()
                .map(app_core::keys::Stroke::parse)
                .collect();
            match strokes {
                Ok(strokes) => {
                    for s in strokes {
                        window.dispatch_keystroke(crate::frame::keystroke_of(&s), cx);
                    }
                    reply.send(ok(Value::Null)).ok();
                }
                Err(e) => {
                    reply.send(err(e)).ok();
                }
            }
        }
        "type" => {
            for ch in req.body["text"].as_str().unwrap_or("").chars() {
                window.dispatch_keystroke(crate::frame::keystroke_of_char(ch), cx);
            }
            reply.send(ok(Value::Null)).ok();
        }
        "click" => {
            let mark = req.body["mark"].as_str().unwrap_or("");
            let answer = click(frame, mark, window, cx).map_or_else(err, ok);
            reply.send(answer).ok();
        }
        "tree" => {
            let name = req.body["mod"].as_str().unwrap_or("");
            let f = frame.read(cx);
            let tree = f
                .mods
                .mounted
                .get(name)
                .and_then(|m| m.view.as_ref())
                .map(|v| {
                    v.read(cx).snapshot().map_or_else(
                        || "(not drawn yet)".to_owned(),
                        gpui_shell::RenderSnapshot::debug_tree,
                    )
                });
            let answer = match tree {
                Some(t) => json!({"ok": true, "result": {"mod": name, "tree": t}}),
                None => json!({"ok": false, "error": format!("`{name}` is not mounted")}),
            };
            reply.send(answer).ok();
        }
        "check" => check(
            frame,
            req.body["mod"].as_str().unwrap_or(""),
            reply,
            window,
            cx,
        ),
        "quit" => {
            reply.send(ok(Value::Null)).ok();
            cx.quit();
        }
        other => {
            reply.send(err(format!("no op `{other}`"))).ok();
        }
    }
}

/// Clicks the middle of the element a mod marked `mark`, as a pointer
/// would: a press and a release there, through the window's own hit testing.
/// The mark must be in a mounted mod's latest drawing, so a stale position
/// is never clicked.
fn click(
    frame: &Entity<Frame>,
    mark: &str,
    window: &mut Window,
    cx: &mut App,
) -> Result<Value, String> {
    let f = frame.read(cx);
    let drawn = f.mods.mounted.values().any(|m| {
        m.view.as_ref().is_some_and(|v| {
            v.read(cx)
                .snapshot()
                .is_some_and(|s| s.debug_tree().contains(&format!("{mark:?}")))
        })
    });
    let bounds = f.shared.marks.borrow().get(mark).copied();
    let (Some(bounds), true) = (bounds, drawn) else {
        return Err(format!("no mod shows a mark `{mark}`"));
    };
    let at = bounds.center();
    let down = gpui::PlatformInput::MouseDown(gpui::MouseDownEvent {
        button: gpui::MouseButton::Left,
        position: at,
        modifiers: gpui::Modifiers::default(),
        click_count: 1,
        first_mouse: false,
    });
    let up = gpui::PlatformInput::MouseUp(gpui::MouseUpEvent {
        button: gpui::MouseButton::Left,
        position: at,
        modifiers: gpui::Modifiers::default(),
        click_count: 1,
    });
    window.dispatch_event(down, cx);
    window.dispatch_event(up, cx);
    Ok(json!({"mark": mark, "x": f32::from(at.x), "y": f32::from(at.y)}))
}

/// Loads a mod into a hidden place, draws it once, and says whether either failed.
fn check(
    frame: &Entity<Frame>,
    name: &str,
    reply: std::sync::mpsc::Sender<Value>,
    window: &mut Window,
    cx: &mut App,
) {
    let home = frame.read(cx).home.clone();
    let dir = if name.contains('/') {
        Some(PathBuf::from(name))
    } else {
        home.mod_dir(name).map(|(d, _)| d)
    };
    let Some(dir) = dir else {
        reply
            .send(
                json!({"ok": false, "error": format!("no mod `{name}` in mods/ or shipped/mods/")}),
            )
            .ok();
        return;
    };
    let runtime = frame.read(cx).mods.runtime.clone();
    match crate::mods::load(&runtime, &dir, window, cx) {
        Err(e) => {
            let result = json!({"mod": name, "dir": dir, "loaded": false, "error": e});
            note_check(frame, &dir, &result, cx);
            reply.send(json!({"ok": true, "result": result})).ok();
        }
        Ok(view) => {
            frame.update(cx, |f, cx| {
                f.probe = Some(view.clone());
                cx.notify();
            });
            let f = frame.clone();
            window.on_next_frame(move |window, _| {
                window.on_next_frame(move |_, cx| {
                    let error = view.read(cx).build_error().map(str::to_owned);
                    let drew = view.read(cx).snapshot().is_some();
                    f.update(cx, |f, cx| {
                        f.probe = None;
                        cx.notify();
                    });
                    let ok = error.is_none() && drew;
                    let result = json!({"mod": dir.file_name().map(|n| n.to_string_lossy().into_owned()), "dir": dir, "loaded": true, "drew": ok, "error": error});
                    note_check(&f, &dir, &result, cx);
                    reply.send(json!({"ok": true, "result": result})).ok();
                });
                window.refresh();
            });
            window.refresh();
        }
    }
}

/// Keeps what a check said of a mod in the app folder, for Customize, with
/// the time it was checked.
fn note_check(frame: &Entity<Frame>, dir: &std::path::Path, result: &Value, cx: &mut App) {
    let Some(name) = dir.file_name().map(|n| n.to_string_lossy().into_owned()) else {
        return;
    };
    let mut result = result.clone();
    result["atMs"] = json!(
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(0))
    );
    frame.update(cx, |f, cx| {
        f.note_check(&name, result);
        f.publish();
        f.mods.refresh_all(cx);
        cx.notify();
    });
}

/// Writes the mod API's types: gpui-shell's (which include `dispatch`) and ours alone.
fn write_types(home: &AppHome, runtime: &ShellRuntime) {
    // Written by hand rather than with `write_type_declarations`, which also
    // writes a copy beside every mod under the folder, shipped ones included.
    let jsconfig = json!({
        "compilerOptions": {"checkJs": true, "module": "esnext", "target": "es2022", "moduleResolution": "bundler", "noEmit": true},
        "include": ["gpui-kit.d.ts", "dispatch.d.ts", "mods/**/*.js", "shipped/mods/**/*.js"],
    });
    for (file, text) in [
        ("gpui-kit.d.ts", runtime.type_declarations()),
        ("jsconfig.json", format!("{jsconfig:#}\n")),
    ] {
        if let Err(e) = std::fs::write(home.root.join(file), text) {
            eprintln!("could not write {file}: {e}");
        }
    }
    let ours = format!(
        "// Written by dispatch-app on every start: the `dispatch` module mods import.\n\
         // gpui-kit.d.ts has the elements and styles; AGENTS.md says how to write a mod.\n\
         declare module \"dispatch\" {{\n{}}}\n",
        api::DECLARATIONS
    );
    std::fs::write(home.root.join("dispatch.d.ts"), ours).ok();
}

/// Registers the fonts the app ships (Geist and Geist Mono), so the
/// default settings' fonts are there on any machine. When they cannot be
/// registered the frame falls back to the system's fonts.
fn register_fonts(cx: &mut App) {
    let fonts: Vec<std::borrow::Cow<'static, [u8]>> = shipped::SHIPPED
        .iter()
        .filter(|(path, _)| {
            let path = std::path::Path::new(path);
            path.starts_with("fonts")
                && path
                    .extension()
                    .is_some_and(|e| e.eq_ignore_ascii_case("ttf"))
        })
        .map(|(_, bytes)| std::borrow::Cow::Borrowed(*bytes))
        .collect();
    if let Err(e) = cx.text_system().add_fonts(fonts) {
        eprintln!("dispatch-app: the shipped fonts did not load, using the system's: {e:#}");
    }
}

/// The window's size: `DISPATCH_APP_SIZE=WIDTHxHEIGHT`, else 1280 by 800.
fn window_size() -> (f32, f32) {
    std::env::var("DISPATCH_APP_SIZE")
        .ok()
        .and_then(|s| {
            let (w, h) = s.split_once('x')?;
            Some((w.trim().parse().ok()?, h.trim().parse().ok()?))
        })
        .unwrap_or((1280.0, 800.0))
}
