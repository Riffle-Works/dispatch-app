//! What tells the person an ask waits on them outside the window: a
//! notification for each new one, and the count on the Dock icon. The page
//! decides what is new (`shell/ask-alerts.ts`); clicking the notification
//! brings the window forward, and the page opens that ask.

use tauri::{AppHandle, Manager};
use tauri_plugin_notification::NotificationExt;

/// Shows one notification: the ask's question, what it does and who asks.
#[tauri::command]
pub fn ask_notify(app: AppHandle, title: String, body: String) -> Result<(), String> {
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| e.to_string())
}

/// Puts the number of asks on the Dock icon; none clears it.
#[tauri::command]
pub fn ask_badge(app: AppHandle, count: u32) -> Result<(), String> {
    let Some(w) = app.get_webview_window("main") else {
        return Ok(());
    };
    w.set_badge_count((count > 0).then_some(i64::from(count)))
        .map_err(|e| e.to_string())
}
