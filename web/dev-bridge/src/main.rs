//! Dev only. Serves what `web/src-tauri` gives the webview, over plain HTTP,
//! so `web/` can run in any browser against a scratch core: `vite dev` plus
//! Playwright, on Linux or in the cloud, with no Tauri window.
//!
//!   POST /invoke/<command>   body: the command's args as JSON → its result as JSON
//!                            (500 with a JSON string on error, like a rejected `invoke`)
//!   GET  /events             Server-Sent Events, one `{event, payload}` per message
//!
//! The commands and events mirror `src-tauri/src/main.rs` (snapshot, call,
//! launch_options, panel_files, panel_source, settings_get, settings_set,
//! ready, bench_report, terminal_attach, terminal_call, terminal_detach,
//! onboarding_state, onboarding_set, agents_status, agents_install,
//! pick_folder (`DISPATCH_WEB_PICK` names the folder), notify_test, setup_scan
//! (src-tauri's own `setup.rs`; `DISPATCH_WEB_HOME` scans a scratch home), the
//! coach's permissions_status (`DISPATCH_WEB_PERMS`, JSON), permission_request,
//! settings_open and coach_* (no overlay window in a browser);
//! `DISPATCH_WEB_OVERSEER_PROGRAM`/`_SCRIPT` make overseer.open run a fake agent;
//! core://state, core://lists, core://overseer, core://flagged, core://event,
//! panels://changed, settings://changed, terminal://output, terminal://closed).
//! Keep the two in step. The webview side is `web/src/dev/bridge.ts`, which
//! installs Tauri's own `mockIPC` when `VITE_DISPATCH_BRIDGE` is set.
//!
//! Binds 127.0.0.1 only. Port: `DISPATCH_BRIDGE_PORT` (default 5180).

use std::collections::{BTreeMap, HashMap};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, SystemTime};

#[path = "../../src-tauri/src/setup.rs"]
mod setup;

use app_core::home::AppHome;
use core_client::{Client, CorePaths, Notification};
use model::{CoreState, FeedHandle, FeedMsg, Mirror};
use serde_json::{Map, Value, json};

/// The shipped web mods, written into the app folder as src-tauri does.
const SHIPPED_MODS: &[(&str, &str)] = &[(
    "review-queue",
    include_str!("../../examples/review-queue/panel.tsx"),
)];

struct Model {
    state: CoreState,
    mirror: Mirror,
}

/// Everyone listening on /events.
#[derive(Default, Clone)]
struct Hub(Arc<Mutex<Vec<Sender<String>>>>);

impl Hub {
    fn emit(&self, event: &str, payload: impl Into<Value>) {
        let line = json!({"event": event, "payload": payload.into()}).to_string();
        self.0
            .lock()
            .expect("lock")
            .retain(|tx| tx.send(line.clone()).is_ok());
    }
}

struct Bridge {
    feed: FeedHandle,
    model: Arc<Mutex<Model>>,
    home: AppHome,
    hub: Hub,
    /// Terminal attachments, each on a core connection of its own (as in
    /// `src-tauri/src/terminals.rs`).
    terminals: Mutex<HashMap<String, Arc<Client>>>,
}

/// `terminal_attach`: attach on a new connection and forward its output.
fn terminal_attach(b: &Bridge, params: &Value) -> Result<Value, String> {
    let client = Client::connect(&CorePaths::from_env()).map_err(|e| e.to_string())?;
    let answer = client
        .call("terminal.attach", params)
        .map_err(|e| e.to_string())?;
    let attach = answer["attach"].as_str().unwrap_or_default().to_owned();
    let notes = client
        .take_notifications()
        .ok_or("no notification stream")?;
    b.terminals
        .lock()
        .expect("lock")
        .insert(attach.clone(), Arc::new(client));
    let hub = b.hub.clone();
    std::thread::spawn(move || {
        for note in notes {
            let Notification::Other { method, params } = note else {
                continue;
            };
            if params["attach"] != attach.as_str() {
                continue;
            }
            match method.as_str() {
                "terminal.output" => hub.emit("terminal://output", params),
                "terminal.closed" => return hub.emit("terminal://closed", params),
                _ => {}
            }
        }
        hub.emit(
            "terminal://closed",
            json!({"attach": attach, "reason": "disconnected"}),
        );
    });
    Ok(answer)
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

/// The same as `on_feed` in src-tauri, emitting to the hub instead of the webview.
fn on_feed(hub: &Hub, model: &Mutex<Model>, feed: &FeedHandle, msg: FeedMsg) {
    let mut m = model.lock().expect("lock");
    match msg {
        FeedMsg::State(s) => {
            if s != m.state {
                m.state = s.clone();
                hub.emit(
                    "core://state",
                    serde_json::to_value(&s).unwrap_or(Value::Null),
                );
            }
        }
        FeedMsg::Snapshot(s) => {
            let overseer = std::mem::take(&mut m.mirror.overseer);
            m.mirror = Mirror::from_snapshot(&s);
            m.mirror.overseer = overseer;
            let lists = Value::Object(m.mirror.lists.clone());
            hub.emit(
                "core://lists",
                json!({"seq": m.mirror.seq, "lists": lists, "whole": true}),
            );
        }
        FeedMsg::Overseer(read) => {
            m.mirror.overseer.replace(&read);
            hub.emit("core://overseer", m.mirror.overseer.to_json());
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
                    hub.emit(
                        "core://lists",
                        json!({"seq": seq, "lists": lists_json(&m.mirror, names)}),
                    );
                }
                if overseer {
                    hub.emit("core://overseer", m.mirror.overseer.to_json());
                }
                for item in change.newly_flagged {
                    hub.emit("core://flagged", item);
                }
                // As src-tauri/src/feed.rs sends it: panels read `params.project`.
                hub.emit(
                    "core://event",
                    json!({"seq": seq, "kind": kind, "params": params}),
                );
            }
            Err(_) => feed.resubscribe(),
        },
        FeedMsg::RunLog { .. } | FeedMsg::RunEntry(_) => {}
    }
}

fn mods_dir(home: &AppHome) -> PathBuf {
    home.root.join("panels")
}

/// `settings_get`/`settings_set`, as `src-tauri/src/settings.rs`.
fn shipped_settings() -> Value {
    app_core::shipped::file("settings.json")
        .and_then(|b| serde_json::from_slice(b).ok())
        .unwrap_or(Value::Null)
}

fn read_json(p: &Path) -> Value {
    std::fs::read_to_string(p)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or(Value::Null)
}

fn settings_resolved(personal: &Path) -> (Value, Option<String>) {
    let mine = read_json(personal);
    let merged = app_core::settings::merge(&shipped_settings(), &mine);
    let error = app_core::settings::Settings::resolve(&shipped_settings(), &mine).err();
    (merged, error)
}

fn settings_set(b: &Bridge, path: &str, value: Value) -> Result<Value, String> {
    if path == "appearance" {
        if !matches!(value.as_str(), Some("system" | "light" | "dark")) {
            return Err("appearance is system, light or dark".into());
        }
    } else if path == "density" {
        if !matches!(value.as_str(), Some("compact" | "comfortable")) {
            return Err("density is compact or comfortable".into());
        }
    } else {
        app_core::settings::check_settable(path)?;
    }
    let personal = b.home.layered("settings.json").0;
    let mut mine = read_json(&personal);
    app_core::settings::set_path(&mut mine, path, value)?;
    if let Some(dir) = personal.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(&mine).map_err(|e| e.to_string())?;
    std::fs::write(&personal, text + "\n").map_err(|e| e.to_string())?;
    let (settings, _) = settings_resolved(&personal);
    b.hub.emit("settings://changed", settings.clone());
    Ok(settings)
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

/// The Hub panel's steps, as `src-tauri/src/hub.rs` serves them.
fn hub_command(home: &AppHome, name: &str, arg: &dyn Fn(&str) -> Value) -> Result<Value, String> {
    use app_core::hub as mods;
    // As the host: panels only, so it writes only under the app folder's `mods/`.
    let panel_only = |e: &mods::Entry| {
        if e.kind == mods::Kind::Panel {
            Ok(())
        } else {
            Err(format!(
                "this window installs only panels from the hub; `{}` is a {}",
                e.id,
                mods::kind_word(e.kind)
            ))
        }
    };
    let id = arg("id").as_str().unwrap_or_default().to_owned();
    let place = |e: &mods::Entry| {
        let p = mods::place(home, e);
        p.strip_prefix(&home.root)
            .map_or_else(|_| p.display().to_string(), |r| r.display().to_string())
    };
    match name {
        "hub_list" => Ok(mods::listing(home, &mods::index()?)),
        "hub_preview" => {
            let e = mods::find(&id)?;
            let target = mods::fetch_entry(home, &e)?;
            Ok(json!({ "entry": e, "place": place(&e), "files": mods::files(&target) }))
        }
        "hub_install" => {
            let e = mods::find_pinned(&id, arg("commit").as_str())?;
            panel_only(&e)?;
            mods::install(home, &e)?;
            Ok(Value::String(place(&e)))
        }
        _ => Ok(Value::String(
            mods::remove(home, &id)?.display().to_string(),
        )),
    }
}

/// Runs the installed core with `args --json`, as src-tauri's `onboarding` does.
fn core_json(args: &[&str]) -> Result<Value, String> {
    let bin = model::find::installed(&model::find::candidates_from_env(None))
        .ok_or("Dispatch's core is not installed")?;
    let out = std::process::Command::new(bin)
        .args(args)
        .arg("--json")
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_owned());
    }
    serde_json::from_slice(&out.stdout).map_err(|e| e.to_string())
}

/// One command, by the name the webview invokes.
fn command(b: &Bridge, name: &str, args: &Value) -> Result<Value, String> {
    let arg = |k: &str| args.get(k).cloned().unwrap_or(Value::Null);
    match name {
        "snapshot" => {
            let m = b.model.lock().expect("lock");
            Ok(json!({
                "core": m.state,
                "seq": m.mirror.seq,
                "lists": Value::Object(m.mirror.lists.clone()),
                "overseer": m.mirror.overseer.to_json(),
            }))
        }
        "call" => {
            let method = arg("method").as_str().unwrap_or_default().to_owned();
            if core_client::method(&method).is_none() {
                return Err(format!("the core has no method `{method}`"));
            }
            let client = b.feed.client().ok_or("no core is connected")?;
            let mut params = match arg("params") {
                Value::Null => json!({}),
                p => p,
            };
            // Screenshots: the Overseer runs a scripted fake agent, no model.
            if method == "overseer.open"
                && let Ok(program) = std::env::var("DISPATCH_WEB_OVERSEER_PROGRAM")
            {
                params["program"] = json!(program);
                if let Ok(script) = std::env::var("DISPATCH_WEB_OVERSEER_SCRIPT") {
                    params["env"] = json!({ "DISPATCH_FAKE_SCRIPT": script });
                }
            }
            let out = client.call(&method, &params).map_err(|e| e.to_string());
            if method.starts_with("overseer.") {
                b.feed.reread_overseer();
            }
            out
        }
        "launch_options" => {
            let var = |k: &str| std::env::var(k).ok();
            Ok(json!({
                "bench": var("DISPATCH_WEB_BENCH"),
                "view": var("DISPATCH_WEB_VIEW"),
                "theme": var("DISPATCH_WEB_THEME"),
                "board": var("DISPATCH_WEB_BOARD"),
                "welcome": var("DISPATCH_WEB_WELCOME"),
            }))
        }
        "panel_files" => {
            let dir = mods_dir(&b.home);
            let files: Vec<Value> = stamps(&dir)
                .into_iter()
                .map(|(name, at)| {
                    let path = mod_file(&dir, &name).map(|p| p.display().to_string());
                    json!({"name": name, "stamp": at.to_string(), "path": path})
                })
                .collect();
            Ok(json!({"dir": dir.display().to_string(), "files": files}))
        }
        "panel_source" => {
            let name = arg("name").as_str().unwrap_or_default().to_owned();
            if !app_core::layout::valid_name(&name) {
                return Err(format!("`{name}` is not a panel name"));
            }
            let file =
                mod_file(&mods_dir(&b.home), &name).ok_or(format!("no panel file `{name}`"))?;
            std::fs::read_to_string(file)
                .map(Value::String)
                .map_err(|e| e.to_string())
        }
        "settings_get" => {
            let personal = b.home.layered("settings.json").0;
            let (settings, error) = settings_resolved(&personal);
            Ok(
                json!({"settings": settings, "error": error, "file": personal.display().to_string()}),
            )
        }
        "settings_set" => settings_set(b, arg("path").as_str().unwrap_or_default(), arg("value")),
        "terminal_attach" => terminal_attach(b, &arg("params")),
        "terminal_call" => {
            let method = arg("method").as_str().unwrap_or_default().to_owned();
            if !method.starts_with("terminal.") || core_client::method(&method).is_none() {
                return Err(format!("`{method}` is not a terminal method"));
            }
            let attach = arg("attach").as_str().unwrap_or_default().to_owned();
            let client = b
                .terminals
                .lock()
                .expect("lock")
                .get(&attach)
                .cloned()
                .ok_or("not attached")?;
            client
                .call(&method, &arg("params"))
                .map_err(|e| e.to_string())
        }
        "terminal_detach" => {
            let attach = arg("attach").as_str().unwrap_or_default().to_owned();
            if let Some(client) = b.terminals.lock().expect("lock").remove(&attach) {
                client
                    .call("terminal.detach", &json!({ "attach": attach }))
                    .ok();
            }
            Ok(Value::Null)
        }
        "hub_list" | "hub_preview" | "hub_install" | "hub_remove" => {
            hub_command(&b.home, name, &arg)
        }
        "onboarding_state" => {
            let seen = ["onboarded", "settings.json"]
                .iter()
                .any(|f| b.home.root.join(f).exists());
            Ok(json!({ "done": seen }))
        }
        "onboarding_set" => {
            let flag = b.home.root.join("onboarded");
            if arg("done").as_bool() == Some(true) {
                std::fs::create_dir_all(&b.home.root).map_err(|e| e.to_string())?;
                std::fs::write(&flag, "dev\n").map_err(|e| e.to_string())?;
            } else {
                std::fs::remove_file(&flag).ok();
            }
            Ok(Value::Null)
        }
        "agents_status" => core_json(&["mcp", "status"]),
        // Writes agents' config files: only with DISPATCH_WEB_AGENTS=install
        // (and a scratch HOME), since any page can reach this port.
        "agents_install" => {
            if std::env::var("DISPATCH_WEB_AGENTS").as_deref() != Ok("install") {
                return Err(
                    "dev-bridge: set DISPATCH_WEB_AGENTS=install (with a scratch HOME) to install"
                        .into(),
                );
            }
            core_json(&["mcp", "install", "all"])?;
            core_json(&["mcp", "status"])
        }
        "pick_folder" => std::env::var("DISPATCH_WEB_PICK")
            .map(Value::String)
            .map_err(|_| "dev-bridge: set DISPATCH_WEB_PICK to the folder to pick".to_owned()),
        "notify_test" => Ok(Value::Null),
        "setup_scan" => {
            let scan = match std::env::var_os("DISPATCH_WEB_HOME") {
                Some(h) => Ok(setup::scan(Path::new(&h), None)),
                None => setup::scan_here(),
            }?;
            serde_json::to_value(scan).map_err(|e| e.to_string())
        }
        "permissions_status" => Ok(std::env::var("DISPATCH_WEB_PERMS")
            .ok()
            .and_then(|p| serde_json::from_str(&p).ok())
            .unwrap_or_else(|| {
                json!({ "notifications": "not_determined", "fullDiskAccess": "denied", "bundleId": null })
            })),
        "permission_request" => Ok(json!("not_determined")),
        "settings_open" | "coach_show" | "coach_hide" => Ok(Value::Null),
        "coach_spec" | "coach_frame" => Ok(Value::Null),
        "ready" | "bench_report" => {
            println!("dev-bridge: {name} {args}");
            Ok(Value::Null)
        }
        _ => Err(format!("dev-bridge: no command `{name}`")),
    }
}

fn respond(s: &mut TcpStream, status: &str, body: &str) {
    let _ = write!(
        s,
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: *\r\n\
         Access-Control-Allow-Headers: content-type\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
}

fn serve(b: &Bridge, mut s: TcpStream) {
    let mut r = BufReader::new(s.try_clone().expect("clone"));
    let mut first = String::new();
    if r.read_line(&mut first).is_err() {
        return;
    }
    let mut parts = first.split_whitespace();
    let (verb, path) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
    let mut len = 0usize;
    loop {
        let mut h = String::new();
        if r.read_line(&mut h).is_err() || h.trim().is_empty() {
            break;
        }
        if let Some((k, v)) = h.split_once(':')
            && k.eq_ignore_ascii_case("content-length")
        {
            len = v.trim().parse().unwrap_or(0);
        }
    }
    match (verb, path) {
        ("OPTIONS", _) => respond(&mut s, "204 No Content", ""),
        ("GET", "/events") => {
            let (tx, rx) = channel();
            b.hub.0.lock().expect("lock").push(tx);
            let head = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\n\
                        Access-Control-Allow-Origin: *\r\nConnection: keep-alive\r\n\r\n: hello\n\n";
            if s.write_all(head.as_bytes()).is_err() {
                return;
            }
            loop {
                let msg = match rx.recv_timeout(Duration::from_secs(15)) {
                    Ok(line) => format!("data: {line}\n\n"),
                    Err(std::sync::mpsc::RecvTimeoutError::Timeout) => ": ping\n\n".into(),
                    Err(_) => return,
                };
                if s.write_all(msg.as_bytes())
                    .and_then(|()| s.flush())
                    .is_err()
                {
                    return;
                }
            }
        }
        ("POST", p) if p.starts_with("/invoke/") => {
            let mut body = vec![0; len];
            if r.read_exact(&mut body).is_err() {
                return respond(&mut s, "400 Bad Request", "\"bad body\"");
            }
            let args: Value = serde_json::from_slice(&body).unwrap_or(Value::Null);
            match command(b, &p["/invoke/".len()..], &args) {
                Ok(v) => respond(&mut s, "200 OK", &v.to_string()),
                Err(e) => respond(
                    &mut s,
                    "500 Internal Server Error",
                    &Value::String(e).to_string(),
                ),
            }
        }
        _ => respond(&mut s, "404 Not Found", "\"not found\""),
    }
}

fn main() {
    let home = AppHome::from_env();
    std::fs::create_dir_all(&home.root).ok();
    for (name, source) in SHIPPED_MODS {
        let dir = mods_dir(&home).join(name);
        if !dir.exists() && std::fs::create_dir_all(&dir).is_ok() {
            std::fs::write(dir.join("panel.tsx"), source).ok();
        }
    }
    let hub = Hub::default();
    let model = Arc::new(Mutex::new(Model {
        state: CoreState::Looking,
        mirror: Mirror::default(),
    }));
    let slot: Arc<OnceLock<FeedHandle>> = Arc::default();
    let (feed, _thread) = {
        let (slot, hub, m) = (slot.clone(), hub.clone(), model.clone());
        model::follow(
            CorePaths::from_env(),
            model::find::candidates_from_env(None),
            move |msg| {
                let feed = loop {
                    if let Some(f) = slot.get() {
                        break f;
                    }
                    std::thread::yield_now();
                };
                on_feed(&hub, &m, feed, msg);
                true
            },
        )
    };
    slot.set(feed.clone()).ok();

    // The panel-file watcher, as in src-tauri.
    {
        let (hub, dir) = (hub.clone(), mods_dir(&home));
        std::thread::spawn(move || {
            let mut last = stamps(&dir);
            loop {
                std::thread::sleep(Duration::from_millis(300));
                let now = stamps(&dir);
                if now != last {
                    let changed: Vec<&String> = now
                        .keys()
                        .chain(last.keys())
                        .filter(|k| now.get(*k) != last.get(*k))
                        .collect();
                    hub.emit("panels://changed", json!({"changed": changed}));
                    last = now;
                }
            }
        });
    }

    let port = std::env::var("DISPATCH_BRIDGE_PORT").unwrap_or_else(|_| "5180".into());
    let listener = TcpListener::bind(format!("127.0.0.1:{port}")).expect("bind the bridge port");
    println!(
        "dev-bridge: http://127.0.0.1:{port} (app folder {})",
        home.root.display()
    );
    let bridge = Arc::new(Bridge {
        feed,
        model,
        home,
        hub,
        terminals: Mutex::default(),
    });
    for s in listener.incoming().flatten() {
        let b = bridge.clone();
        std::thread::spawn(move || serve(&b, s));
    }
}
