//! The first-run welcome (`web/src/onboarding`): whether it was finished, and
//! the host-side steps it needs. Finishing or skipping writes `onboarded` in
//! the app's home; with no such file the window opens on the welcome, unless
//! the home is an existing install's (it has a `settings.json`).
//!
//! Agents: the core's own `mcp install` (no core method does it), run as the
//! core binary so the entry it writes names that binary and this core's home.

use std::path::{Path, PathBuf};
use std::process::Command;

use app_core::home::AppHome;
use serde_json::{Value, json};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;

pub struct Onboarding {
    flag: PathBuf,
    settings: PathBuf,
    core_bin: Option<PathBuf>,
}

impl Onboarding {
    pub fn new(home: &AppHome, core_bin: Option<PathBuf>) -> Onboarding {
        Onboarding {
            flag: home.root.join("onboarded"),
            settings: home.layered("settings.json").0,
            core_bin,
        }
    }

    /// The installed core binary, found as the feed finds it.
    fn core(&self) -> Result<PathBuf, String> {
        model::find::installed(&model::find::candidates_from_env(self.core_bin.as_deref()))
            .ok_or_else(|| "Dispatch's core is not installed".to_owned())
    }
}

/// Runs the core with `args` and `--json`: its JSON result, or why it refused.
fn core_json(bin: PathBuf, args: Vec<&'static str>) -> Result<Value, String> {
    let out = Command::new(&bin)
        .args(&args)
        .arg("--json")
        .output()
        .map_err(|e| format!("run {}: {e}", bin.display()))?;
    if out.status.success() {
        return serde_json::from_slice(&out.stdout)
            .map_err(|e| format!("read the core's answer: {e}"));
    }
    let err = String::from_utf8_lossy(&out.stderr);
    // A refusal is JSON on stderr under --json: say its message and hint.
    let said = serde_json::from_str::<Value>(err.trim())
        .ok()
        .and_then(|v| {
            let e = v.get("error").unwrap_or(&v);
            let msg = e.get("message")?.as_str()?.to_owned();
            Some(match e.get("hint").and_then(Value::as_str) {
                Some(h) => format!("{msg}. {h}"),
                None => msg,
            })
        });
    Err(said.unwrap_or_else(|| err.trim().to_owned()))
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())
}

/// Whether the welcome was finished. An install from before the welcome
/// existed has a `settings.json` but no flag: it is marked finished now,
/// so an upgrade does not greet a person who already uses the app.
fn seen(flag: &Path, settings: &Path) -> bool {
    if flag.exists() {
        return true;
    }
    if !settings.exists() {
        return false;
    }
    let _ = std::fs::write(flag, "existing\n");
    true
}

#[tauri::command]
pub fn onboarding_state(o: State<'_, Onboarding>) -> Value {
    json!({ "done": seen(&o.flag, &o.settings) })
}

/// Marks the welcome finished (or not, to show it on the next launch).
#[tauri::command]
pub fn onboarding_set(o: State<'_, Onboarding>, done: bool) -> Result<(), String> {
    if done {
        if let Some(dir) = o.flag.parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        std::fs::write(&o.flag, format!("{}\n", env!("CARGO_PKG_VERSION")))
            .map_err(|e| e.to_string())
    } else {
        match std::fs::remove_file(&o.flag) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        }
    }
}

/// Each agent `mcp install` knows: found on this machine, and set up or not.
#[tauri::command]
pub async fn agents_status(o: State<'_, Onboarding>) -> Result<Value, String> {
    let bin = o.core()?;
    blocking(move || core_json(bin, vec!["mcp", "status"])).await?
}

/// Puts Dispatch into every agent found (`mcp install all`), then their status.
#[tauri::command]
pub async fn agents_install(o: State<'_, Onboarding>) -> Result<Value, String> {
    let bin = o.core()?;
    blocking(move || {
        core_json(bin.clone(), vec!["mcp", "install", "all"])?;
        core_json(bin, vec!["mcp", "status"])
    })
    .await?
}

/// What setup's import step can bring in (`setup.rs`), read-only.
#[tauri::command]
pub async fn setup_scan() -> Result<crate::setup::Scan, String> {
    blocking(crate::setup::scan_here).await?
}

/// The folder the person picks in the system's panel, if any.
#[tauri::command]
pub async fn pick_folder(app: AppHandle) -> Result<Option<String>, String> {
    blocking(move || {
        app.dialog()
            .file()
            .set_title("Add a project")
            .blocking_pick_folder()
            .and_then(|p| p.into_path().ok())
            .map(|p| p.display().to_string())
    })
    .await
}

/// Shows one notification. The first one is what makes macOS ask the person
/// whether Dispatch may notify them.
#[tauri::command]
pub fn notify_test(app: AppHandle) -> Result<(), String> {
    app.notification()
        .builder()
        .title("Dispatch")
        .body("Notifications are on. Dispatch tells you here when an agent needs you.")
        .show()
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::seen;

    #[test]
    fn an_existing_install_is_marked_seen_and_a_new_one_is_not() {
        let dir = tempfile::tempdir().unwrap();
        let (flag, settings) = (dir.path().join("onboarded"), dir.path().join("settings.json"));
        assert!(!seen(&flag, &settings));
        assert!(!flag.exists());
        std::fs::write(&settings, "{}").unwrap();
        assert!(seen(&flag, &settings));
        assert!(flag.exists());
        std::fs::remove_file(&settings).unwrap();
        assert!(seen(&flag, &settings));
    }
}
