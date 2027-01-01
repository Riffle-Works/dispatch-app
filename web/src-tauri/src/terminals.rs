//! Terminals: each attachment runs on a core connection of its own (as the
//! GPUI terminal did), and what the core streams on it is forwarded to the
//! webview as `terminal://output` (`{attach, data, repaint}`, data base64, for
//! the page's terminal to write) and `terminal://closed` (`{attach, reason, exitCode}`).

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use core_client::{Client, Notification};
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, State};

use crate::place::Chosen;

#[derive(Default)]
pub struct Terminals {
    open: Mutex<HashMap<String, Arc<Client>>>,
}

/// Attaches to a terminal (`terminal.attach`'s params) and starts forwarding.
#[tauri::command]
pub async fn terminal_attach(
    app: AppHandle,
    terminals: State<'_, Terminals>,
    chosen: State<'_, Arc<Chosen>>,
    params: Value,
) -> Result<Value, String> {
    let place = chosen.place.clone();
    let (client, answer) = tauri::async_runtime::spawn_blocking(move || {
        let client = place.connect().map_err(|e| e.to_string())?;
        let answer = client
            .call("terminal.attach", &params)
            .map_err(|e| e.to_string())?;
        Ok::<_, String>((Arc::new(client), answer))
    })
    .await
    .map_err(|e| e.to_string())??;
    let attach = answer["attach"].as_str().unwrap_or_default().to_owned();
    let notes = client
        .take_notifications()
        .ok_or("no notification stream")?;
    terminals
        .open
        .lock()
        .expect("lock")
        .insert(attach.clone(), client);
    let id = attach.clone();
    std::thread::Builder::new()
        .name(format!("terminal-{id}"))
        .spawn(move || {
            for note in notes {
                let Notification::Other { method, params } = note else {
                    continue;
                };
                if params["attach"] != id.as_str() {
                    continue;
                }
                match method.as_str() {
                    "terminal.output" => {
                        app.emit("terminal://output", params).ok();
                    }
                    "terminal.closed" => {
                        app.emit("terminal://closed", params).ok();
                        return;
                    }
                    _ => {}
                }
            }
            app.emit(
                "terminal://closed",
                json!({"attach": id, "reason": "disconnected"}),
            )
            .ok();
        })
        .map_err(|e| e.to_string())?;
    Ok(answer)
}

/// A core call on an attachment's own connection (`terminal.input`,
/// `terminal.resize`, `terminal.credit`, ...).
#[tauri::command]
pub async fn terminal_call(
    terminals: State<'_, Terminals>,
    attach: String,
    method: String,
    params: Value,
) -> Result<Value, String> {
    if !method.starts_with("terminal.") || core_client::method(&method).is_none() {
        return Err(format!("`{method}` is not a terminal method"));
    }
    let client = terminals
        .open
        .lock()
        .expect("lock")
        .get(&attach)
        .cloned()
        .ok_or("not attached")?;
    tauri::async_runtime::spawn_blocking(move || client.call(&method, &params))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())
}

/// Detaches and closes the attachment's connection.
#[tauri::command]
pub fn terminal_detach(terminals: State<'_, Terminals>, attach: String) {
    if let Some(client) = terminals.open.lock().expect("lock").remove(&attach) {
        std::thread::spawn(move || {
            client
                .call("terminal.detach", &json!({ "attach": attach }))
                .ok()
        });
    }
}
