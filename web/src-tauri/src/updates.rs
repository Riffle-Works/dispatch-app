//! Updating the app: the 1.0.2 updater (`crates/dispatch-app/src/update.rs`,
//! compiled here as is) driven the way the GPUI frame drives it. It looks soon
//! after start and every six hours; on the person's yes it downloads the DMG,
//! checks the signature (team 6G9AQYBJ47, `foo.dispatch.Dispatch`), swaps the
//! bundle, restarts the bundled core, reopens `Contents/MacOS/dispatch-app` and
//! quits. Agents keep running in their terminal holders.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, State};

#[path = "../../../crates/dispatch-app/src/update.rs"]
#[allow(dead_code, clippy::all, clippy::pedantic)]
pub mod update;

pub struct Updates {
    pub state: Arc<Mutex<Value>>,
    pub core_bin: Option<PathBuf>,
}

impl Updates {
    pub fn new(core_bin: Option<PathBuf>) -> Updates {
        Updates {
            state: Arc::new(Mutex::new(update::initial_state())),
            core_bin,
        }
    }
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(0))
}

fn publish(app: &AppHandle, state: &Mutex<Value>) {
    let s = state.lock().expect("lock").clone();
    app.emit("update://state", s).ok();
}

#[tauri::command]
pub fn update_state(updates: State<'_, Updates>) -> Value {
    updates.state.lock().expect("lock").clone()
}

/// Looks for a newer Dispatch off the main thread.
#[tauri::command]
pub fn update_check(app: AppHandle, updates: State<'_, Updates>) {
    check(&app, &updates.state);
}

fn check(app: &AppHandle, state: &Arc<Mutex<Value>>) {
    {
        let mut s = state.lock().expect("lock");
        if !s["busy"].is_null() {
            return;
        }
        if !update::enabled() {
            s["error"] = json!(update::NOT_A_BUNDLE);
            drop(s);
            publish(app, state);
            return;
        }
        s["busy"] = json!("Looking for a newer Dispatch");
        s["error"] = Value::Null;
    }
    publish(app, state);
    let (app, state) = (app.clone(), state.clone());
    std::thread::spawn(move || {
        let found = update::check();
        {
            let mut s = state.lock().expect("lock");
            s["busy"] = Value::Null;
            s["checkedAtMs"] = json!(now_ms());
            match found {
                Ok(r) => s["latest"] = serde_json::to_value(&r).unwrap_or(Value::Null),
                Err(e) => s["error"] = json!(e),
            }
        }
        publish(&app, &state);
    });
}

/// Installs the newer Dispatch found by `update_check`, then reopens and quits.
#[tauri::command]
pub fn update_install(app: AppHandle, updates: State<'_, Updates>) -> Result<(), String> {
    let state = updates.state.clone();
    let release: update::Release = {
        let s = state.lock().expect("lock");
        if !s["busy"].is_null() {
            return Err("already busy".into());
        }
        serde_json::from_value(s["latest"].clone())
            .map_err(|_| "No newer Dispatch is known yet.".to_owned())?
    };
    let bundle = update::this_bundle().ok_or(update::NOT_A_BUNDLE)?;
    let core_bin = model::find::installed(&model::find::candidates_from_env(
        updates.core_bin.as_deref(),
    ));
    let paths = core_client::CorePaths::from_env();
    std::thread::spawn(move || {
        let step = |st: update::Step| {
            state.lock().expect("lock")["busy"] = json!(st.words(&release.version));
            publish(&app, &state);
        };
        let done = update::install(&release, &bundle, core_bin.as_deref(), &paths, &step).and_then(
            |done| {
                if let Some(note) = &done.core_note {
                    eprintln!("dispatch-app: updated to {}; {note}", release.version);
                }
                update::reopen_after(std::process::id(), &done.program)
            },
        );
        match done {
            Ok(()) => {
                state.lock().expect("lock")["busy"] =
                    json!(format!("Reopening Dispatch {}", release.version));
                publish(&app, &state);
                app.exit(0);
            }
            Err(e) => {
                let mut s = state.lock().expect("lock");
                s["busy"] = Value::Null;
                s["error"] = json!(e);
                drop(s);
                publish(&app, &state);
            }
        }
    });
    Ok(())
}

/// Looks 5 s after start, then every 6 h, as the GPUI window does.
pub fn schedule(app: &AppHandle) {
    if !update::enabled() {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        let mut wait = Duration::from_secs(5);
        loop {
            std::thread::sleep(wait);
            wait = Duration::from_secs(6 * 60 * 60);
            let state = app.state::<Updates>().state.clone();
            check(&app, &state);
        }
    });
}
