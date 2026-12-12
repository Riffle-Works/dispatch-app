//! Browser panes: a session's Browser pane is a child webview of the main
//! window, labelled `browser-<id>` and laid over the pane's rectangle. A page
//! cannot call Dispatch: app commands answer only webview `main`
//! (`only_main`), the capabilities name webview `main` alone, and a page may
//! only navigate to http(s). Each load is forwarded as `browser://page`
//! (`{id, url, loading}`) for the address bar.

use serde::Deserialize;
use serde_json::json;
use tauri::webview::{PageLoadEvent, WebviewBuilder};
use tauri::ipc::Invoke;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Runtime, Url, Webview, WebviewUrl};

/// The pane's rectangle in the main webview, in CSS pixels.
#[derive(Debug, Deserialize)]
pub struct Rect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// The webview's label for pane `id`, which must be `[A-Za-z0-9_-]`.
fn label(id: &str) -> Result<String, String> {
    let ok = !id.is_empty()
        && id.len() <= 128
        && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
    if ok { Ok(format!("browser-{id}")) } else { Err(format!("bad browser id `{id}`")) }
}

/// Wraps the app's command handler so only the app's own pages (webviews
/// `main` and the setup `coach`) reach it: a Browser pane's page is refused.
pub fn only_main<R: Runtime>(
    inner: impl Fn(Invoke<R>) -> bool + Send + Sync + 'static,
) -> impl Fn(Invoke<R>) -> bool + Send + Sync + 'static {
    move |invoke| {
        if matches!(invoke.message.webview_ref().label(), "main" | "coach") {
            inner(invoke)
        } else {
            invoke.resolver.reject("not available to this page");
            true
        }
    }
}

/// Only http and https pages open.
fn page(url: &str) -> Result<Url, String> {
    let u = Url::parse(url).map_err(|e| format!("bad URL: {e}"))?;
    match u.scheme() {
        "http" | "https" => Ok(u),
        s => Err(format!("{s}: pages do not open here")),
    }
}

fn view(app: &AppHandle, id: &str) -> Result<Webview, String> {
    app.get_webview(&label(id)?).ok_or_else(|| "no browser open".to_owned())
}

fn place(view: &Webview, rect: &Rect) -> Result<(), String> {
    view.set_position(LogicalPosition::new(rect.x, rect.y)).map_err(|e| e.to_string())?;
    view.set_size(LogicalSize::new(rect.w.max(1.0), rect.h.max(1.0))).map_err(|e| e.to_string())
}

/// Opens pane `id` at `url` over `rect`, or navigates it when it is open.
#[tauri::command]
pub async fn browser_open(app: AppHandle, id: String, url: String, rect: Rect) -> Result<(), String> {
    let name = label(&id)?;
    let url = page(&url)?;
    if let Some(open) = app.get_webview(&name) {
        return open.navigate(url).map_err(|e| e.to_string());
    }
    let window = app.get_window("main").ok_or("no main window")?;
    let events = app.clone();
    let builder = WebviewBuilder::new(&name, WebviewUrl::External(url))
        .on_navigation(|u| matches!(u.scheme(), "http" | "https"))
        .on_page_load(move |_, load| {
        let loading = matches!(load.event(), PageLoadEvent::Started);
        let _ = events.emit("browser://page", json!({ "id": id, "url": load.url().as_str(), "loading": loading }));
    });
    let size = LogicalSize::new(rect.w.max(1.0), rect.h.max(1.0));
    window
        .add_child(builder, LogicalPosition::new(rect.x, rect.y), size)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

/// Moves pane `id` over its rectangle again (resize, scroll, dock width).
#[tauri::command]
pub async fn browser_bounds(app: AppHandle, id: String, rect: Rect) -> Result<(), String> {
    place(&view(&app, &id)?, &rect)
}

/// Shows or hides pane `id`: hidden whenever the pane is not in front.
#[tauri::command]
pub async fn browser_show(app: AppHandle, id: String, visible: bool) -> Result<(), String> {
    let v = view(&app, &id)?;
    if visible { v.show() } else { v.hide() }.map_err(|e| e.to_string())
}

/// `back`, `forward`, `reload`, or `url` (with `url`) in pane `id`.
#[tauri::command]
pub async fn browser_go(app: AppHandle, id: String, action: String, url: Option<String>) -> Result<(), String> {
    let v = view(&app, &id)?;
    match action.as_str() {
        "back" => v.eval("history.back()"),
        "forward" => v.eval("history.forward()"),
        "reload" => v.reload(),
        "url" => v.navigate(page(url.as_deref().unwrap_or_default())?),
        other => return Err(format!("unknown action `{other}`")),
    }
    .map_err(|e| e.to_string())
}

/// Closes pane `id`'s webview, when it has one.
#[tauri::command]
pub async fn browser_close(app: AppHandle, id: String) -> Result<(), String> {
    match app.get_webview(&label(&id)?) {
        Some(v) => v.close().map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::{label, page};

    /// A Browser pane's page shares window `main`, so the capabilities must
    /// name the app's webview, not its window.
    #[test]
    fn capabilities_name_the_main_webview_only() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities");
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            let cap: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
            assert!(cap.get("windows").is_none(), "{} names windows", path.display());
            assert!(cap.get("remote").is_none(), "{} grants remote URLs", path.display());
            assert_eq!(cap["webviews"], serde_json::json!(["main"]), "{}", path.display());
        }
    }

    #[test]
    fn ids_and_pages_are_checked() {
        assert_eq!(label("claude-code-33de0f").unwrap(), "browser-claude-code-33de0f");
        for bad in ["", "a/b", "x y", "../main"] {
            assert!(label(bad).is_err(), "{bad}");
        }
        assert!(page("https://example.com").is_ok());
        assert!(page("http://localhost:3000/x").is_ok());
        for bad in ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi", "nope"] {
            assert!(page(bad).is_err(), "{bad}");
        }
    }
}
