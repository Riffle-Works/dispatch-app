//! The first-run welcome (`web/src/onboarding`): whether it was finished, where
//! it was left, and the host-side steps it needs. Finishing or skipping writes
//! `onboarded` in the app's home; with no such file the window opens on the
//! welcome, unless the home is an existing install's (it has a
//! `settings.json`). Until then each step is saved to `onboarding.json`, so a
//! restart (macOS asks for one after Full Disk Access) resumes there.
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
    progress: PathBuf,
    settings: PathBuf,
    core_bin: Option<PathBuf>,
}

impl Onboarding {
    pub fn new(home: &AppHome, core_bin: Option<PathBuf>) -> Onboarding {
        Onboarding {
            flag: home.root.join("onboarded"),
            progress: home.root.join("onboarding.json"),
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
    let out = core_client::local::quiet(&mut Command::new(&bin))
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

/// Whether the welcome was finished and, while it is not, where it was left
/// (`null` when never started or unreadable).
fn state(flag: &Path, settings: &Path, progress: &Path) -> Value {
    let done = seen(flag, settings);
    let left = if done { Value::Null } else { read_progress(progress) };
    json!({ "done": done, "progress": left })
}

fn read_progress(path: &Path) -> Value {
    std::fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice::<Value>(&b).ok())
        .filter(Value::is_object)
        .unwrap_or(Value::Null)
}

/// Written whole and then renamed, so a quit mid-write leaves the last one.
fn write_progress(path: &Path, progress: &Value) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, progress.to_string()).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| e.to_string())
}

fn remove(path: &Path) -> Result<(), String> {
    match std::fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

/// Marks it finished: the flag written, the saved progress gone.
fn finish(flag: &Path, progress: &Path) -> Result<(), String> {
    if let Some(dir) = flag.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(flag, format!("{}\n", env!("CARGO_PKG_VERSION"))).map_err(|e| e.to_string())?;
    remove(progress)
}

#[tauri::command]
pub fn onboarding_state(o: State<'_, Onboarding>) -> Value {
    state(&o.flag, &o.settings, &o.progress)
}

/// Saves where the welcome is (`{ step, seen, made }`), on every change.
#[tauri::command]
pub fn onboarding_progress(o: State<'_, Onboarding>, progress: Value) -> Result<(), String> {
    write_progress(&o.progress, &progress)
}

/// Marks the welcome finished (or not, to show it from the start on the
/// next launch).
#[tauri::command]
pub fn onboarding_set(o: State<'_, Onboarding>, done: bool) -> Result<(), String> {
    if done {
        finish(&o.flag, &o.progress)
    } else {
        remove(&o.flag)?;
        remove(&o.progress)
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

/// The run file the person picks, to go on with its run here.
#[tauri::command]
pub async fn pick_run_file(app: AppHandle) -> Result<Option<String>, String> {
    blocking(move || {
        app.dialog()
            .file()
            .set_title("Open a run")
            .add_filter("Dispatch run", &["dispatchrun"])
            .blocking_pick_file()
            .and_then(|p| p.into_path().ok())
            .map(|p| p.display().to_string())
    })
    .await
}

/// Where the person saves `run`, to open on another computer.
#[tauri::command]
pub async fn save_run_file(app: AppHandle, run: String) -> Result<Option<String>, String> {
    blocking(move || {
        app.dialog()
            .file()
            .set_title("Move a run")
            .set_file_name(format!("{run}.dispatchrun"))
            .add_filter("Dispatch run", &["dispatchrun"])
            .blocking_save_file()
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
    use serde_json::json;

    use super::{finish, seen, state, write_progress};

    #[test]
    fn a_step_saved_comes_back_until_setup_is_finished() {
        let dir = tempfile::tempdir().unwrap();
        let (flag, settings, progress) = (
            dir.path().join("onboarded"),
            dir.path().join("settings.json"),
            dir.path().join("onboarding.json"),
        );
        assert_eq!(state(&flag, &settings, &progress), json!({ "done": false, "progress": null }));

        let left = json!({ "step": "permissions", "seen": ["look", "agents", "permissions"], "made": { "agents": true } });
        write_progress(&progress, &left).unwrap();
        assert_eq!(state(&flag, &settings, &progress), json!({ "done": false, "progress": left }));
        let later = json!({ "step": "phone", "seen": ["look", "phone"], "made": {} });
        write_progress(&progress, &later).unwrap();
        assert_eq!(state(&flag, &settings, &progress)["progress"], later, "the last step saved wins");

        finish(&flag, &progress).unwrap();
        assert!(!progress.exists());
        assert_eq!(state(&flag, &settings, &progress), json!({ "done": true, "progress": null }));
    }

    #[test]
    fn a_damaged_save_starts_setup_over_instead_of_failing() {
        let dir = tempfile::tempdir().unwrap();
        let progress = dir.path().join("onboarding.json");
        for junk in ["{\"step\":", "[1,2]", "\"permissions\""] {
            std::fs::write(&progress, junk).unwrap();
            let s = state(&dir.path().join("onboarded"), &dir.path().join("settings.json"), &progress);
            assert_eq!(s["progress"], serde_json::Value::Null, "{junk}");
        }
    }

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
