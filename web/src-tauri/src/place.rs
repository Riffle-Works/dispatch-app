//! Where Dispatch runs: on this Mac, or on another of the person's machines,
//! so agents go on with the Mac closed (`core.machine` in settings.json, the
//! name this Mac's core knows it by). Changing it reopens the window, since
//! everything shown belongs to one core.
//!
//! This Mac's own core stays, whichever is chosen: it knows the way to the
//! other machines and holds the projects that were not moved. `call_here`
//! asks it, for the Settings page that changes all this. No Tauri here but
//! the commands' own types, so the dev bridge compiles this same file.

use std::path::{Path, PathBuf};

use app_core::home::AppHome;
use core_client::{Client, CorePaths, Place};
use serde_json::{Value, json};

/// The place in use, and how to reach this Mac's own core.
pub struct Chosen {
    pub place: Place,
    personal: PathBuf,
    paths: CorePaths,
    candidates: Vec<PathBuf>,
}

impl Chosen {
    /// What settings.json says, with `bin` the person's `core.bin`. A machine
    /// needs this Mac's core program to get there; without one it is this Mac.
    pub fn from_settings(home: &AppHome, bin: Option<&Path>) -> Chosen {
        let personal = home.layered("settings.json").0;
        let paths = CorePaths::from_env();
        let candidates = model::find::candidates_from_env(bin);
        let place = match (machine(&personal), model::find::installed(&candidates)) {
            (Some(machine), Some(bin)) => Place::On {
                machine,
                bin,
                paths: paths.clone(),
            },
            _ => Place::Here(paths.clone()),
        };
        Chosen {
            place,
            personal,
            paths,
            candidates,
        }
    }

    pub fn candidates(&self) -> Vec<PathBuf> {
        self.candidates.clone()
    }

    /// Calls this Mac's own core, starting it when none runs.
    pub fn call_here(&self, method: &str, params: &Value) -> Result<Value, String> {
        let client = match Client::connect(&self.paths) {
            Ok(client) => client,
            Err(first) => {
                let bin = model::find::installed(&self.candidates).ok_or(first.to_string())?;
                model::find::start(&bin, &self.paths).map_err(|e| e.to_string())?;
                Client::connect(&self.paths).map_err(|e| e.to_string())?
            }
        };
        client.call(method, params).map_err(|e| e.to_string())
    }

    /// Makes `machine` (or, with none, this Mac) where Dispatch runs from the
    /// next launch on. A machine must answer first.
    pub fn choose(&self, machine: Option<&str>) -> Result<(), String> {
        if let Some(machine) = machine {
            let bin = model::find::installed(&self.candidates)
                .ok_or("Dispatch's core is not installed on this computer")?;
            let there = Place::On {
                machine: machine.to_owned(),
                bin,
                paths: self.paths.clone(),
            };
            there
                .connect()
                .map_err(|e| format!("{machine} did not answer: {e}"))?;
        }
        write(&self.personal, machine)
    }
}

fn read(personal: &Path) -> Value {
    std::fs::read_to_string(personal)
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or(Value::Null)
}

/// `core.machine`, when the person's file names one.
fn machine(personal: &Path) -> Option<String> {
    read(personal)["core"]["machine"]
        .as_str()
        .filter(|m| !m.is_empty())
        .map(str::to_owned)
}

/// Not through `settings_set`: where Dispatch runs is no setting a panel may
/// change on its own.
fn write(personal: &Path, machine: Option<&str>) -> Result<(), String> {
    let mut mine = read(personal);
    app_core::settings::set_path(&mut mine, "core.machine", json!(machine))?;
    if let Some(dir) = personal.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let text = serde_json::to_string_pretty(&mine).map_err(|e| e.to_string())?;
    std::fs::write(personal, text + "\n").map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_choice_is_kept_beside_the_persons_other_settings() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("settings.json");
        assert_eq!(machine(&file), None);
        std::fs::write(&file, r#"{"theme":"light","core":{"bin":"/x"}}"#).unwrap();
        write(&file, Some("box")).unwrap();
        assert_eq!(machine(&file).as_deref(), Some("box"));
        let kept = read(&file);
        assert_eq!((&kept["theme"], &kept["core"]["bin"]), (&json!("light"), &json!("/x")));
        write(&file, None).unwrap();
        assert_eq!(machine(&file), None);
    }
}
