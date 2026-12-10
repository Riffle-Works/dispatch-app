//! The person's settings: `app-core`'s rules, the same `settings.json` the
//! GPUI window reads (shipped defaults with the person's file laid over them).
//! The window adds two keys of its own: `appearance` (`system`, `light` or
//! `dark`) and `density` (`compact` or `comfortable`).

use std::path::{Path, PathBuf};

use app_core::home::AppHome;
use app_core::settings::{Settings, check_settable, merge, set_path};
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, State};

pub struct Prefs {
    pub personal: PathBuf,
}

impl Prefs {
    pub fn new(home: &AppHome) -> Prefs {
        Prefs {
            personal: home.layered("settings.json").0,
        }
    }
}

fn shipped() -> Value {
    app_core::shipped::file("settings.json")
        .and_then(|b| serde_json::from_slice(b).ok())
        .unwrap_or(Value::Null)
}

fn read(p: &Path) -> Value {
    std::fs::read_to_string(p)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or(Value::Null)
}

/// The settings as the window uses them, and why they did not resolve if not.
pub fn resolved(personal: &Path) -> (Value, Option<String>) {
    let mine = read(personal);
    let merged = merge(&shipped(), &mine);
    let error = Settings::resolve(&shipped(), &mine).err();
    (merged, error)
}

/// The person's `core.bin`, if their settings resolve and name one.
pub fn core_bin(home: &AppHome) -> Option<PathBuf> {
    let mine = read(&home.layered("settings.json").0);
    let s = Settings::resolve(&shipped(), &mine).ok()?;
    s.core.bin.map(PathBuf::from)
}

#[tauri::command]
pub fn settings_get(prefs: State<'_, Prefs>) -> Value {
    let (settings, error) = resolved(&prefs.personal);
    json!({"settings": settings, "error": error, "file": prefs.personal.display().to_string()})
}

/// Changes one setting in the person's `settings.json`, as `settings.set` does.
#[tauri::command]
pub fn settings_set(
    app: AppHandle,
    prefs: State<'_, Prefs>,
    path: String,
    value: Value,
) -> Result<Value, String> {
    if path == "appearance" {
        if !matches!(value.as_str(), Some("system" | "light" | "dark")) {
            return Err("appearance is system, light or dark".into());
        }
    } else if path == "density" {
        if !matches!(value.as_str(), Some("compact" | "comfortable")) {
            return Err("density is compact or comfortable".into());
        }
    } else {
        check_settable(&path)?;
    }
    let mut mine = read(&prefs.personal);
    set_path(&mut mine, &path, value)?;
    if let Some(dir) = prefs.personal.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(&mine).map_err(|e| e.to_string())?;
    std::fs::write(&prefs.personal, text + "\n").map_err(|e| e.to_string())?;
    let (settings, _) = resolved(&prefs.personal);
    app.emit("settings://changed", &settings).ok();
    Ok(settings)
}
