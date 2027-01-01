//! The core, as the window sees it: `model::follow` finds or starts a core and
//! streams its snapshot and events; `model::Mirror` keeps the state; the
//! webview is told what changed (`model::page`). The webview never applies
//! events itself, only the edits they made, so there is one set of rules (the
//! schema's `x-events`, in `model::mirror`).

use std::sync::{Arc, Mutex, OnceLock};

use model::{CoreState, FeedHandle, FeedMsg, Mirror, Page};
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, State};

use crate::place::Chosen;
use crate::{browser, browser_act};

pub struct Model {
    pub state: CoreState,
    pub mirror: Mirror,
    pub page: Page,
}

pub struct Core {
    pub feed: FeedHandle,
    pub model: Arc<Mutex<Model>>,
}

impl Core {
    /// Starts following the core where the person has Dispatch run.
    pub fn start(app: &AppHandle, chosen: &Chosen) -> Core {
        let model = Arc::new(Mutex::new(Model {
            state: CoreState::Looking,
            mirror: Mirror::default(),
            page: Page::default(),
        }));
        let slot: Arc<OnceLock<FeedHandle>> = Arc::default();
        let (handle, m, s) = (app.clone(), model.clone(), slot.clone());
        let (feed, _thread) = model::follow_at(
            chosen.place.clone(),
            chosen.candidates(),
            move |msg| {
                // The handle is set right after `follow` returns; the first
                // messages wait the few microseconds until then.
                let feed = loop {
                    if let Some(f) = s.get() {
                        break f;
                    }
                    std::thread::yield_now();
                };
                apply(&handle, &m, feed, msg);
                true
            },
        );
        slot.set(feed.clone()).ok();
        Core { feed, model }
    }
}

/// What an event means to the sessions' Browser panes.
fn browsers(app: &AppHandle, feed: &FeedHandle, kind: &str, params: &Value) {
    match kind {
        "browser.asked" => {
            if let Some(client) = feed.client() {
                browser_act::serve(app, client, params);
            }
        }
        "session.changed" if params["session"]["state"] == "ended" => {
            if let Some(id) = params["session"]["id"].as_str() {
                browser::over(app, &browser_act::agent_pane(id));
            }
        }
        _ => {}
    }
}

/// Applies one feed message to the model and tells the webview what changed.
fn apply(app: &AppHandle, model: &Mutex<Model>, feed: &FeedHandle, msg: FeedMsg) {
    if let FeedMsg::Event { kind, params, .. } = &msg {
        browsers(app, feed, kind, params);
    }
    let mut guard = model.lock().expect("lock");
    let m = &mut *guard;
    match msg {
        FeedMsg::State(s) => {
            if s != m.state {
                m.state = s.clone();
                app.emit("core://state", &s).ok();
            }
        }
        FeedMsg::Snapshot(s) => {
            let overseer = std::mem::take(&mut m.mirror.overseer);
            let run_logs = std::mem::take(&mut m.mirror.run_logs);
            m.mirror = Mirror::from_snapshot(&s);
            m.mirror.overseer = overseer;
            m.mirror.run_logs = run_logs;
            app.emit("core://lists", m.page.renew(&m.mirror)).ok();
        }
        FeedMsg::Overseer(read) => {
            m.mirror.overseer.replace(&read);
            app.emit("core://overseer", m.mirror.overseer.to_json())
                .ok();
        }
        // The webview is sent what changed (the whole log on a fresh read,
        // else the one new entry), and only while something follows the run.
        FeedMsg::RunLog { run, log } => {
            m.mirror.run_logs.replace(&run, &log);
            if feed.follows(&run) {
                let entries = m.mirror.run_logs.get_json(&run);
                app.emit("core://runlog", json!({"run": run, "entries": entries}))
                    .ok();
            }
        }
        FeedMsg::RunEntry(params) => {
            let followed = params["run"].as_str().is_some_and(|r| feed.follows(r));
            if m.mirror.run_logs.push(&params) && followed {
                app.emit(
                    "core://runlog",
                    json!({"run": params["run"], "entry": params["entry"]}),
                )
                .ok();
            }
        }
        FeedMsg::Event { seq, kind, params } => match m.mirror.apply(seq, &kind, &params) {
            Ok(change) => {
                if let Some(edits) = m.page.edits(&m.mirror, &change) {
                    app.emit("core://lists", edits).ok();
                }
                if change.lists.contains(model::mirror::OVERSEER) {
                    app.emit("core://overseer", m.mirror.overseer.to_json())
                        .ok();
                }
                for item in change.newly_flagged {
                    app.emit("core://flagged", item).ok();
                }
                // Every event, for panels that react to kinds (`useCoreEvent`).
                app.emit(
                    "core://event",
                    json!({"seq": seq, "kind": kind, "params": params}),
                )
                .ok();
            }
            Err(_) => feed.resubscribe(),
        },
    }
}

/// Everything the webview needs on load, and after it missed a message.
#[tauri::command]
pub fn snapshot(core: State<'_, Core>) -> Value {
    let m = core.model.lock().expect("lock");
    let mut out = m.page.lists(&m.mirror);
    out["core"] = json!(m.state);
    out["overseer"] = m.mirror.overseer.to_json();
    out
}

/// Any core method, by name. Unknown names are refused here, before the core.
#[tauri::command]
pub async fn call(core: State<'_, Core>, method: String, params: Value) -> Result<Value, String> {
    let Some(client) = core.feed.client() else {
        return Err("no core is connected".into());
    };
    let feed = core.feed.clone();
    let reread = method.starts_with("overseer.");
    let params = if params.is_null() { json!({}) } else { params };
    let asked = method.clone();
    let out = tauri::async_runtime::spawn_blocking(move || client.call(&method, &params))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| refusal(&asked, &e));
    // Not every answer sends an event; the Overseer is read again soon.
    if reread {
        feed.reread_overseer();
    }
    out
}

/// Any method of this Mac's own core, wherever Dispatch runs: for the
/// Settings page that sets up machines and moves projects to them.
#[tauri::command]
pub async fn call_here(
    chosen: State<'_, std::sync::Arc<Chosen>>,
    method: String,
    params: Value,
) -> Result<Value, String> {
    let chosen = chosen.inner().clone();
    tauri::async_runtime::spawn_blocking(move || chosen.call_here(&method, &params))
        .await
        .map_err(|e| e.to_string())?
}

/// Makes `machine` (or this Mac) where Dispatch runs, once it answered. The
/// page then reopens the window (`app_relaunch`).
#[tauri::command]
pub async fn place_use(
    chosen: State<'_, std::sync::Arc<Chosen>>,
    machine: Option<String>,
) -> Result<(), String> {
    let chosen = chosen.inner().clone();
    tauri::async_runtime::spawn_blocking(move || chosen.choose(machine.as_deref()))
        .await
        .map_err(|e| e.to_string())?
}

/// A run's log, followed from now on: read now, then streamed (`core://runlog`).
/// Each call is one follower, until its `run_unfollow`.
#[tauri::command]
pub fn run_log(core: State<'_, Core>, run: String) -> Value {
    core.feed.follow_run(&run);
    let m = core.model.lock().expect("lock");
    m.mirror.run_logs.get_json(&run)
}

/// Ends one `run_log` follower, as a panel showing the run closes.
#[tauri::command]
pub fn run_unfollow(core: State<'_, Core>, run: String) {
    core.feed.unfollow_run(&run);
}

/// Looks for a core now instead of at the next retry.
#[tauri::command]
pub fn look_now(core: State<'_, Core>) {
    core.feed.look_now();
}

/// The words for a refused call. The core decides which methods it has (the
/// app's copy of its schema may be older), and when it has none by that name
/// the panels are told so in the words they look for.
fn refusal(method: &str, e: &core_client::CallError) -> String {
    match e {
        core_client::CallError::Rpc { kind: Some(k), .. } if k == "method_not_found" => {
            format!("the core has no method `{method}`")
        }
        _ => e.to_string(),
    }
}

#[cfg(test)]
mod refusal_tests {
    use super::refusal;
    use core_client::CallError;

    fn rpc(kind: &str, message: &str) -> CallError {
        CallError::Rpc {
            code: -32601,
            message: message.into(),
            kind: Some(kind.into()),
            hint: None,
        }
    }

    #[test]
    fn a_method_the_core_lacks_is_named_in_the_panels_words() {
        let e = rpc("method_not_found", "no method `team.leave`");
        assert_eq!(
            refusal("team.leave", &e),
            "the core has no method `team.leave`"
        );
    }

    #[test]
    fn any_other_refusal_is_the_cores_own_words() {
        let e = rpc("forbidden", "only you sign this core in");
        assert_eq!(
            refusal("server.login.start", &e),
            "only you sign this core in"
        );
        assert_eq!(refusal("x", &CallError::Timeout), "no answer in time");
    }
}
