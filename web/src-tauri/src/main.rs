//! Spike: Dispatch's window as a Tauri webview. The Rust side is the same
//! client the GPUI window uses: `model::follow` finds or starts a core and
//! streams its snapshot and events, `model::Mirror` keeps the state, and the
//! webview is told what changed. Calls go through `core_client` by name,
//! checked against the schema's method table.
//!
//! Mods: a panel is `<app folder>/web-mods/<name>/panel.tsx`. The webview
//! reads its source, compiles it and mounts it; a watcher here says when a
//! file changed, so an agent's edit shows at once.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime};

use app_core::home::AppHome;
use core_client::CorePaths;
use model::{CoreState, FeedHandle, FeedMsg, Mirror};
use serde_json::{Map, Value, json};
use tauri::{AppHandle, Emitter, Manager, State};

/// When the process started, for the start-up numbers.
static STARTED: OnceLock<Instant> = OnceLock::new();

/// The example mod, written into the app folder when it has none of that name.
const SHIPPED_MODS: &[(&str, &str)] = &[("review-queue", include_str!("../../mods/review-queue/panel.tsx"))];

struct Model {
    state: CoreState,
    mirror: Mirror,
}

struct Core {
    feed: FeedHandle,
    model: Arc<Mutex<Model>>,
    home: AppHome,
}

fn lists_json(mirror: &Mirror, names: impl IntoIterator<Item = &'static str>) -> Value {
    let mut out = Map::new();
    for name in names {
        if let Some(list) = mirror.lists.get(name) {
            out.insert(name.to_owned(), list.clone());
        }
    }
    Value::Object(out)
}

/// Applies one feed message to the model and tells the webview what changed.
fn on_feed(app: &AppHandle, model: &Mutex<Model>, feed: &FeedHandle, msg: FeedMsg) {
    let mut m = model.lock().expect("lock");
    match msg {
        FeedMsg::State(s) => {
            if s != m.state {
                m.state = s.clone();
                app.emit("core://state", &s).ok();
            }
        }
        FeedMsg::Snapshot(s) => {
            let overseer = std::mem::take(&mut m.mirror.overseer);
            m.mirror = Mirror::from_snapshot(&s);
            m.mirror.overseer = overseer;
            let lists = Value::Object(m.mirror.lists.clone());
            app.emit("core://lists", json!({"seq": m.mirror.seq, "lists": lists, "whole": true}))
                .ok();
        }
        FeedMsg::Overseer(read) => {
            m.mirror.overseer.replace(&read);
            app.emit("core://overseer", m.mirror.overseer.to_json()).ok();
        }
        FeedMsg::Event { seq, kind, params } => match m.mirror.apply(seq, &kind, &params) {
            Ok(change) => {
                let overseer = change.lists.contains(model::mirror::OVERSEER);
                let names: Vec<&'static str> = change
                    .lists
                    .iter()
                    .copied()
                    .filter(|n| m.mirror.lists.contains_key(*n))
                    .collect();
                if !names.is_empty() {
                    let lists = lists_json(&m.mirror, names);
                    app.emit("core://lists", json!({"seq": seq, "lists": lists})).ok();
                }
                if overseer {
                    app.emit("core://overseer", m.mirror.overseer.to_json()).ok();
                }
                for item in change.newly_flagged {
                    app.emit("core://flagged", item).ok();
                }
                app.emit("core://event", json!({"seq": seq, "kind": kind})).ok();
            }
            Err(_) => feed.resubscribe(),
        },
        FeedMsg::RunLog { .. } | FeedMsg::RunEntry(_) => {}
    }
}

/// Everything the webview needs on load: it may start after the first messages.
#[tauri::command]
fn snapshot(core: State<'_, Core>) -> Value {
    let m = core.model.lock().expect("lock");
    json!({
        "core": m.state,
        "seq": m.mirror.seq,
        "lists": Value::Object(m.mirror.lists.clone()),
        "overseer": m.mirror.overseer.to_json(),
    })
}

/// Any core method, by name. Unknown names are refused here, before the core.
#[tauri::command]
async fn call(core: State<'_, Core>, method: String, params: Value) -> Result<Value, String> {
    if core_client::method(&method).is_none() {
        return Err(format!("the core has no method `{method}`"));
    }
    let Some(client) = core.feed.client() else {
        return Err("no core is connected".into());
    };
    let feed = core.feed.clone();
    let reread = method.starts_with("overseer.");
    let params = if params.is_null() { json!({}) } else { params };
    let out = tauri::async_runtime::spawn_blocking(move || client.call(&method, &params))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string());
    if reread {
        feed.reread_overseer();
    }
    out
}

/// The webview's first frame with data: prints the start-up time once.
#[tauri::command]
fn ready(what: String) -> u128 {
    let ms = STARTED.get().map_or(0, |s| s.elapsed().as_millis());
    eprintln!("dispatch-web: {what} at {ms} ms after process start");
    ms
}

/// A measurement the webview took (`DISPATCH_WEB_BENCH`): printed, then the app quits.
#[tauri::command]
fn bench_report(app: AppHandle, report: Value) {
    println!("bench {report}");
    if std::env::var_os("DISPATCH_WEB_BENCH_STAY").is_none() {
        app.exit(0);
    }
}

/// How this launch should open, for measuring and screenshots:
/// `DISPATCH_WEB_BENCH`, `DISPATCH_WEB_VIEW`, `DISPATCH_WEB_THEME`, and
/// `DISPATCH_WEB_BOARD` (`<project id or name>:<list|columns>`).
#[tauri::command]
fn launch_options() -> Value {
    let var = |k: &str| std::env::var(k).ok();
    json!({
        "bench": var("DISPATCH_WEB_BENCH"),
        "view": var("DISPATCH_WEB_VIEW"),
        "theme": var("DISPATCH_WEB_THEME"),
        "board": var("DISPATCH_WEB_BOARD"),
    })
}

fn mods_dir(home: &AppHome) -> PathBuf {
    home.root.join("web-mods")
}

fn mod_file(dir: &Path, name: &str) -> Option<PathBuf> {
    ["panel.tsx", "panel.jsx", "panel.js"]
        .iter()
        .map(|f| dir.join(name).join(f))
        .find(|p| p.is_file())
}

fn stamps(dir: &Path) -> BTreeMap<String, u128> {
    let mut out = BTreeMap::new();
    let Ok(entries) = std::fs::read_dir(dir) else {
        return out;
    };
    for e in entries.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if !app_core::layout::valid_name(&name) {
            continue;
        }
        if let Some(file) = mod_file(dir, &name) {
            let at = std::fs::metadata(&file)
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(SystemTime::UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_nanos());
            out.insert(name, at);
        }
    }
    out
}

/// The web mods in the app folder, with a stamp that changes with each edit.
#[tauri::command]
fn mods_list(core: State<'_, Core>) -> Value {
    let dir = mods_dir(&core.home);
    let list: Vec<Value> = stamps(&dir)
        .into_iter()
        .map(|(name, at)| {
            let path = mod_file(&dir, &name).map(|p| p.display().to_string());
            json!({"name": name, "stamp": at.to_string(), "path": path})
        })
        .collect();
    json!(list)
}

/// A web mod's source, for the webview to compile.
#[tauri::command]
fn mod_source(core: State<'_, Core>, name: String) -> Result<String, String> {
    if !app_core::layout::valid_name(&name) {
        return Err(format!("`{name}` is not a mod name"));
    }
    let file = mod_file(&mods_dir(&core.home), &name).ok_or(format!("no mod `{name}`"))?;
    std::fs::read_to_string(file).map_err(|e| e.to_string())
}

/// Writes the shipped web mods the person does not have yet; never overwrites.
fn install_mods(home: &AppHome) {
    for (name, source) in SHIPPED_MODS {
        let dir = mods_dir(home).join(name);
        if dir.exists() {
            continue;
        }
        if std::fs::create_dir_all(&dir).is_ok() {
            std::fs::write(dir.join("panel.tsx"), source).ok();
        }
    }
}

/// Looks at the mod files every 300 ms and says when any changed.
fn watch_mods(app: AppHandle, dir: PathBuf) {
    std::thread::Builder::new()
        .name("web-mods".into())
        .spawn(move || {
            let mut last = stamps(&dir);
            loop {
                std::thread::sleep(Duration::from_millis(300));
                let now = stamps(&dir);
                if now != last {
                    let changed: Vec<&String> = now
                        .iter()
                        .filter(|(k, v)| last.get(*k) != Some(*v))
                        .map(|(k, _)| k)
                        .collect();
                    app.emit("mods://changed", json!({"changed": changed})).ok();
                    last = now;
                }
            }
        })
        .expect("spawn the mod watcher");
}

/// The core program from the person's settings, as the GPUI window reads it.
fn settings_bin(home: &AppHome) -> Option<PathBuf> {
    let (shipped, personal) = home.layered("settings.json");
    let read = |p: &Path| {
        std::fs::read_to_string(p)
            .ok()
            .and_then(|t| serde_json::from_str::<Value>(&t).ok())
            .unwrap_or(Value::Null)
    };
    let s = app_core::settings::Settings::resolve(&read(&shipped), &read(&personal)).ok()?;
    s.core.bin.map(PathBuf::from)
}

fn main() {
    STARTED.get_or_init(Instant::now);
    let home = AppHome::from_env();
    std::fs::create_dir_all(&home.root).ok();
    install_mods(&home);
    let model = Arc::new(Mutex::new(Model {
        state: CoreState::Looking,
        mirror: Mirror::default(),
    }));

    tauri::Builder::default()
        .setup(move |app| {
            let handle = app.handle().clone();
            let feed_slot: Arc<OnceLock<FeedHandle>> = Arc::default();
            let slot = feed_slot.clone();
            let m = model.clone();
            let (feed, _thread) = model::follow(
                CorePaths::from_env(),
                model::find::candidates_from_env(settings_bin(&home).as_deref()),
                move |msg| {
                    // The handle is set right after `follow` returns; the first
                    // messages wait the few microseconds until then.
                    let feed = loop {
                        if let Some(f) = slot.get() {
                            break f;
                        }
                        std::thread::yield_now();
                    };
                    on_feed(&handle, &m, feed, msg);
                    true
                },
            );
            feed_slot.set(feed.clone()).ok();
            watch_mods(app.handle().clone(), mods_dir(&home));
            app.manage(Core {
                feed,
                model: model.clone(),
                home: home.clone(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            snapshot,
            call,
            ready,
            bench_report,
            launch_options,
            mods_list,
            mod_source
        ])
        .run(tauri::generate_context!())
        .expect("run the window");
}
