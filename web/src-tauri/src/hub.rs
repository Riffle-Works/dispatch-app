//! The Hub panel's host side: `app_core::hub` (the same code as
//! `dispatch-app hub`), off the main thread, since each step runs `curl`.
//! The webview cannot fetch dispatch.foo itself (no CORS) and must not write
//! the app folder, so all four steps are here. It installs and removes
//! panels only, so it writes only under the app folder's `mods/`.

use app_core::home::AppHome;
use app_core::hub;
use serde_json::{Value, json};
use tauri::State;

pub struct Hub {
    pub home: AppHome,
}

/// Runs `f` with the app folder on a blocking thread.
async fn off<T: Send + 'static>(
    hub: &State<'_, Hub>,
    f: impl FnOnce(&AppHome) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let home = hub.home.clone();
    tauri::async_runtime::spawn_blocking(move || f(&home))
        .await
        .map_err(|e| e.to_string())?
}

/// The where of `e`, relative to the app folder when it is inside it.
fn shown_place(home: &AppHome, e: &hub::Entry) -> String {
    let p = hub::place(home, e);
    p.strip_prefix(&home.root)
        .map_or_else(|_| p.display().to_string(), |r| r.display().to_string())
}

/// Every reviewed entry, each with `installed` (the commit installed here).
#[tauri::command]
pub async fn hub_list(hub: State<'_, Hub>) -> Result<Value, String> {
    off(&hub, |home| Ok(hub::listing(home, &hub::index()?))).await
}

/// One entry downloaded at its pinned commit: `{entry, place, files}`.
#[tauri::command]
pub async fn hub_preview(hub: State<'_, Hub>, id: String) -> Result<Value, String> {
    off(&hub, move |home| {
        let e = hub::find(&id)?;
        let target = hub::fetch_entry(home, &e)?;
        Ok(json!({ "entry": e, "place": shown_place(home, &e), "files": hub::files(&target) }))
    })
    .await
}

/// What this window installs: panels, into the app folder's `mods/`. The
/// hub's themes and layouts are the GPUI window's and would go elsewhere.
pub fn installable(e: &hub::Entry) -> Result<(), String> {
    if e.kind == hub::Kind::Panel {
        Ok(())
    } else {
        Err(format!(
            "this window installs only panels from the hub; `{}` is a {}",
            e.id,
            hub::kind_word(e.kind)
        ))
    }
}

/// Installs the entry at `commit` (the one previewed); returns where it went.
#[tauri::command]
pub async fn hub_install(
    hub: State<'_, Hub>,
    id: String,
    commit: Option<String>,
) -> Result<String, String> {
    off(&hub, move |home| {
        let e = hub::find_pinned(&id, commit.as_deref())?;
        installable(&e)?;
        hub::install(home, &e)?;
        Ok(shown_place(home, &e))
    })
    .await
}

/// Removes what the hub installed as `id`; returns where it was.
#[tauri::command]
pub async fn hub_remove(hub: State<'_, Hub>, id: String) -> Result<String, String> {
    off(&hub, move |home| {
        if let Some(e) = hub::installed(home).get(&id) {
            installable(e)?;
        }
        let p = hub::remove(home, &id)?;
        Ok(p.display().to_string())
    })
    .await
}
