//! The mod host: one gpui-shell runtime, a `dispatch` module mods import, and
//! the app folder (shipped mods, the guide and the type files) written on start.
//!
//! Mods read the model through functions (`sessions()`, `projects()`), not
//! pushed props. When the model changes the host calls `refresh` on each
//! mounted mod, at most once per batch of events, and the mod renders again.

use std::cell::RefCell;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::SystemTime;

use gpui::{App, Entity, Window};
use gpui_shell::{HostError, HostModule, HostValue, ShellRoot, ShellRuntime, Watcher};
use serde_json::{Value, json};

use crate::model::Model;

/// What `import { ... } from "dispatch"` offers. Also written to `dispatch.d.ts`.
pub const DECLARATIONS: &str = r#"/** A session the core runs. Stub data until phase 3 adds sessions to the core. */
export interface Session {
  id: string;
  label: string;
  agent: string;
  /** One of herdr's words: working, blocked, idle, done. Tolerate others. */
  status: string;
  turns: number;
  costUsd: number;
  lastLine: string;
  updatedAtMs: number;
}
/** A registered project, as the core's `project.list` returns it. */
export interface Project { id: string; name: string; path: string; addedAtMs: number; }
/** Live sessions, optionally only those with one status. */
export function sessions(filter?: { status?: string }): Session[];
/** Registered projects, live from the core. */
export function projects(): Project[];
/** Where the window's copy of the core stands. */
export function status(): { coreSeq: number | null; stubSeq: number | null; coreError: string | null; stubError: string | null };
/** Runs an app command by name (the spike only logs it). */
export function run(command: string, args?: object): null;
"#;

thread_local! {
    static SNAPSHOT: RefCell<Value> = RefCell::new(json!({"sessions": [], "projects": [], "status": {}}));
}

/// Copies the model into what mods read. Cheap at this size; phase 9 should
/// track which keys each mod read, as herdr does, and refresh only those.
pub fn publish(model: &Model) {
    let sessions: Vec<Value> = model
        .sessions()
        .iter()
        .map(|s| json!({"id": s.id, "label": s.label, "agent": s.agent, "status": s.status, "turns": s.turns, "costUsd": s.cost_usd, "lastLine": s.last_line, "updatedAtMs": s.updated_at_ms}))
        .collect();
    let projects = model.core.as_ref().map(|c| serde_json::to_value(&c.projects).unwrap()).unwrap_or(json!([]));
    let status = json!({
        "coreSeq": model.core.as_ref().map(|c| c.seq),
        "stubSeq": model.stub.as_ref().map(|c| c.seq),
        "coreError": model.core_error,
        "stubError": model.stub_error,
    });
    SNAPSHOT.with_borrow_mut(|s| *s = json!({"sessions": sessions, "projects": projects, "status": status}));
}

fn to_host(v: &Value) -> HostValue {
    match v {
        Value::Null => HostValue::Null,
        Value::Bool(b) => HostValue::Bool(*b),
        Value::Number(n) => HostValue::Number(n.as_f64().unwrap_or(0.0)),
        Value::String(s) => HostValue::Str(s.clone()),
        Value::Array(a) => HostValue::Array(a.iter().map(to_host).collect()),
        Value::Object(o) => HostValue::Object(o.iter().map(|(k, v)| (k.clone(), to_host(v))).collect()),
    }
}

fn module() -> HostModule {
    HostModule::new("dispatch")
        .declarations(DECLARATIONS)
        .function("sessions", |a| {
            let want = a.get(0).and_then(|f| f.get("status")).and_then(HostValue::as_str).map(str::to_owned);
            Ok(SNAPSHOT.with_borrow(|s| {
                let all = s["sessions"].as_array().cloned().unwrap_or_default();
                let picked: Vec<Value> = all.into_iter().filter(|x| want.as_deref().is_none_or(|w| x["status"] == w)).collect();
                to_host(&Value::Array(picked))
            }))
        })
        .function("projects", |_| Ok(SNAPSHOT.with_borrow(|s| to_host(&s["projects"]))))
        .function("status", |_| Ok(SNAPSHOT.with_borrow(|s| to_host(&s["status"]))))
        .function("run", |a| {
            let name = a.string(0)?;
            if name.is_empty() {
                return Err(HostError::new("run: a command name is required"));
            }
            println!("mod-command {name} {:?}", a.get(1));
            Ok(HostValue::Null)
        })
}

/// The app folder: `$DISPATCH_APP_HOME`, else `~/.config/dispatch-app`.
pub fn app_home() -> PathBuf {
    std::env::var_os("DISPATCH_APP_HOME").map(PathBuf::from).unwrap_or_else(|| {
        PathBuf::from(std::env::var_os("HOME").unwrap_or_default()).join(".config/dispatch-app")
    })
}

/// Writes the shipped mods, the guide and the type files. Shipped files are
/// replaced on every start; personal mods (other folder names) are left alone.
pub fn write_app_folder(home: &Path, runtime: &ShellRuntime) -> std::io::Result<()> {
    let shipped = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../defaults");
    copy_dir(&shipped, home)?;
    runtime.write_type_declarations(home)?;
    std::fs::write(
        home.join("dispatch.d.ts"),
        format!("// Written by dispatch-app on every start.\ndeclare module \"dispatch\" {{\n{DECLARATIONS}}}\n"),
    )?;
    Ok(())
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        let dest = to.join(e.file_name());
        if e.file_type()?.is_dir() {
            copy_dir(&e.path(), &dest)?;
        } else {
            let bytes = std::fs::read(e.path())?;
            if std::fs::read(&dest).ok().as_ref() != Some(&bytes) {
                std::fs::write(&dest, bytes)?;
            }
        }
    }
    Ok(())
}

/// One mounted mod: its root view and, while it lives, its file watcher.
pub struct Mounted {
    pub root: Entity<ShellRoot>,
    pub _watch: Option<Watcher>,
}

pub struct Host {
    pub runtime: Rc<ShellRuntime>,
    pub mounted: Vec<Mounted>,
}

impl Host {
    pub fn new(cx: &mut App) -> anyhow::Result<Self> {
        gpui_shell::init(cx);
        gpui_shell::policy::update_default(|p| p.with_host_module(module()).expect("dispatch module is valid"));
        let runtime = ShellRuntime::new(cx)?;
        Ok(Host { runtime, mounted: vec![] })
    }

    /// Loads `mods/<name>/` and watches it; a load error is returned, not drawn.
    pub fn mount(&mut self, name: &str, window: &mut Window, cx: &mut App) -> anyhow::Result<Entity<ShellRoot>> {
        let dir = app_home().join("mods").join(name);
        let root = self.runtime.try_load(&dir, window, cx)?;
        let watch = self.runtime.watch(&root, window, cx).map_err(|e| eprintln!("{name}: no hot reload: {e:#}")).ok();
        self.mounted.push(Mounted { root: root.clone(), _watch: watch });
        Ok(root)
    }

    /// Keeps `mods/<name>.error` in step with the mod's source: written with the
    /// reason when the saved file fails to load, removed when it loads again.
    /// gpui-shell's watcher already keeps the last good view on screen, but it
    /// keeps the reason private to the view, so the host loads its own throwaway
    /// copy to learn it. Returns whether the source changed.
    pub fn check_errors(&self, name: &str, last: &mut Option<SystemTime>, window: &mut Window, cx: &mut App) -> bool {
        let dir = app_home().join("mods").join(name);
        let stamp = newest_stamp(&dir);
        if stamp == *last {
            return false;
        }
        let first = last.is_none();
        *last = stamp;
        if first {
            return false;
        }
        let error_file = app_home().join("mods").join(format!("{name}.error"));
        match self.runtime.try_load(&dir, window, cx) {
            Ok(_) => {
                let _ = std::fs::remove_file(&error_file);
                println!("mod-ok {name}");
            }
            Err(e) => {
                let _ = std::fs::write(&error_file, format!("{e:#}\n"));
                println!("mod-error {name}: {}", format!("{e:#}").lines().next().unwrap_or(""));
            }
        }
        true
    }

    pub fn refresh_all(&self, cx: &mut App) {
        for m in &self.mounted {
            let _ = self.runtime.refresh(&m.root, cx);
        }
    }
}

fn newest_stamp(dir: &Path) -> Option<SystemTime> {
    std::fs::read_dir(dir).ok()?.flatten().filter_map(|e| e.metadata().ok()?.modified().ok()).max()
}
