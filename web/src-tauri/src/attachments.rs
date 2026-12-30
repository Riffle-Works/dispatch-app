//! The Overseer transcript's thumbnails: the bytes of an image a person
//! attached, read by `app_core::attachments` from the core's conversation
//! folders only, answered raw (an `ArrayBuffer` in the page, not JSON).

use std::path::PathBuf;
use std::sync::Arc;

use tauri::State;
use tauri::ipc::Response;

use crate::place::Chosen;

#[tauri::command]
pub async fn overseer_attachment(
    chosen: State<'_, Arc<Chosen>>,
    path: String,
) -> Result<Response, String> {
    if let Some(machine) = chosen.place.machine() {
        return Err(format!("the image is on {machine}"));
    }
    let core_dir = core_client::CorePaths::from_env().dir;
    tauri::async_runtime::spawn_blocking(move || {
        app_core::attachments::read(&core_dir, &PathBuf::from(path))
    })
    .await
    .map_err(|e| e.to_string())?
    .map(Response::new)
}
