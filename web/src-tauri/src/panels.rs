//! Panels as files. Every panel ships inside the app (`web/src/panels/`), and
//! the person (or their agent) can replace one, or add one, with a file in the
//! app folder:
//!
//! ```text
//! <app folder>/panels/<name>/panel.tsx    a React component; wins over the shipped <name>
//! ```
//!
//! This side lists the folder, serves a panel's source and says when a file
//! changed; the webview compiles and mounts it (`src/shell/file-panels.tsx`).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use app_core::home::AppHome;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, State};

pub struct Panels {
    pub dir: PathBuf,
}

impl Panels {
    pub fn new(home: &AppHome) -> Panels {
        Panels {
            dir: home.root.join("panels"),
        }
    }
}

const FILES: [&str; 3] = ["panel.tsx", "panel.jsx", "panel.js"];

fn file_of(dir: &Path, name: &str) -> Option<PathBuf> {
    FILES
        .iter()
        .map(|f| dir.join(name).join(f))
        .find(|p| p.is_file())
}

/// Each panel file's name and a stamp that changes with every edit.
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
        if let Some(file) = file_of(dir, &name) {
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

/// The panel files in the app folder.
#[tauri::command]
pub fn panel_files(panels: State<'_, Panels>) -> Value {
    let list: Vec<Value> = stamps(&panels.dir)
        .into_iter()
        .map(|(name, at)| {
            let path = file_of(&panels.dir, &name).map(|p| p.display().to_string());
            json!({"name": name, "stamp": at.to_string(), "path": path})
        })
        .collect();
    json!({"dir": panels.dir.display().to_string(), "files": list})
}

/// A panel file's source, for the webview to compile.
#[tauri::command]
pub fn panel_source(panels: State<'_, Panels>, name: String) -> Result<String, String> {
    if !app_core::layout::valid_name(&name) {
        return Err(format!("`{name}` is not a panel name"));
    }
    let file = file_of(&panels.dir, &name).ok_or(format!("no panel file `{name}`"))?;
    std::fs::read_to_string(file).map_err(|e| e.to_string())
}

/// Looks at the panel files every 300 ms (as the GPUI app polls its mods) and
/// emits `panels://changed` with the names whose file appeared, changed or went.
pub fn watch(app: AppHandle, dir: PathBuf) {
    std::thread::Builder::new()
        .name("panel-files".into())
        .spawn(move || {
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
                    app.emit("panels://changed", json!({"changed": changed}))
                        .ok();
                    last = now;
                }
            }
        })
        .expect("spawn the panel watcher");
}
