//! Browser panes: a session's Browser pane is a child webview of the main
//! window, labelled `browser-<id>` and laid over the pane's rectangle. A page
//! cannot call Dispatch: app commands answer only webview `main`
//! (`only_main`), the capabilities name webview `main` alone, and a page may
//! only navigate to http(s). Each load is forwarded as `browser://page`
//! (`{id, url, loading}`) for the address bar. A session's agent has a pane of
//! its own, `agent:<id>` (`browser_act.rs`), with its own cookies and storage:
//! it starts signed out, and the person's sign-ins reach it only through
//! `browser_share.rs`.

use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};

use serde::Deserialize;
use serde_json::json;
use tauri::webview::{PageLoadEvent, WebviewBuilder};
use tauri::ipc::Invoke;
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Runtime, Url, Webview, WebviewUrl};

use crate::browser_share::Site;

/// Begins the id of an agent's pane. No person's has a `:`.
pub const AGENT: &str = "agent:";

/// The pane's rectangle in the main webview, in CSS pixels.
#[derive(Debug, Deserialize)]
pub struct Rect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// The webview's label for pane `id`, which must be `[A-Za-z0-9_-]`, after
/// `agent:` for an agent's.
fn label(id: &str) -> Result<String, String> {
    let name = id.strip_prefix(AGENT).unwrap_or(id);
    let ok = !name.is_empty()
        && name.len() <= 128
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-');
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
pub fn page(url: &str) -> Result<Url, String> {
    let u = Url::parse(url).map_err(|e| format!("bad URL: {e}"))?;
    match u.scheme() {
        "http" | "https" => Ok(u),
        s => Err(format!("{s}: pages do not open here")),
    }
}

pub fn view(app: &AppHandle, id: &str) -> Result<Webview, String> {
    app.get_webview(&label(id)?).ok_or_else(|| "no browser open".to_owned())
}

fn place(view: &Webview, rect: &Rect) -> Result<(), String> {
    view.set_position(LogicalPosition::new(rect.x, rect.y)).map_err(|e| e.to_string())?;
    view.set_size(LogicalSize::new(rect.w.max(1.0), rect.h.max(1.0))).map_err(|e| e.to_string())
}

/// How many page loads a pane has started and finished, so an agent's act can
/// wait for the page it leads to.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Loads {
    pub started: u32,
    pub finished: u32,
}

/// What is known of a pane beside its webview.
#[derive(Debug, Default)]
pub struct Pane {
    pub loads: Loads,
    /// Its session's agent has a page open: leaving the pane hides it.
    pub driven: bool,
    /// It is in front, where the person sees it.
    pub shown: bool,
    /// The sites whose sign-in the person shared with this agent.
    pub shares: Vec<Site>,
    /// Where it was last kept from going, next to a shared site.
    pub refused: Option<String>,
}

/// Every pane, by id.
#[derive(Default)]
pub struct Panes(Mutex<HashMap<String, Pane>>);

impl Panes {
    /// Reads or changes pane `id`.
    pub fn with<T>(app: &AppHandle, id: &str, f: impl FnOnce(&mut Pane) -> T) -> T {
        let panes = app.state::<Panes>();
        let mut all = panes.0.lock().unwrap_or_else(PoisonError::into_inner);
        f(all.entry(id.to_owned()).or_default())
    }

    pub fn loads(app: &AppHandle, id: &str) -> Loads {
        Self::with(app, id, |p| p.loads)
    }

    fn forget(app: &AppHandle, id: &str) {
        let panes = app.state::<Panes>();
        panes.0.lock().unwrap_or_else(PoisonError::into_inner).remove(id);
    }
}

/// Opens pane `id` for its agent while the person is elsewhere: a page of an
/// ordinary size, hidden until the pane is in front.
pub fn open_hidden(app: &AppHandle, id: &str, url: Url) -> Result<(), String> {
    add(app, id, url, &Rect { x: 0.0, y: 0.0, w: 1100.0, h: 760.0 })?.hide().map_err(|e| e.to_string())
}

/// Opens pane `id` at `url` over `rect`, or navigates it when it is open.
#[tauri::command]
pub async fn browser_open(app: AppHandle, id: String, url: String, rect: Rect) -> Result<(), String> {
    let name = label(&id)?;
    let url = page(&url)?;
    if let Some(open) = app.get_webview(&name) {
        return open.navigate(url).map_err(|e| e.to_string());
    }
    add(&app, &id, url, &rect).map(|_| ())
}

/// Adds pane `id`'s webview to the window.
fn add(app: &AppHandle, id: &str, url: Url, rect: &Rect) -> Result<Webview, String> {
    let name = label(id)?;
    let window = app.get_window("main").ok_or("no main window")?;
    let (events, id) = (app.clone(), id.to_owned());
    let (gate, gated) = (app.clone(), id.clone());
    let builder = WebviewBuilder::new(&name, WebviewUrl::External(url))
        .initialization_script(include_str!("browser_console.js"))
        // An agent's sign-ins are its own, and go with its page.
        .incognito(id.starts_with(AGENT))
        // Asked of each redirect, too.
        .on_navigation(move |u| {
            matches!(u.scheme(), "http" | "https")
                && Panes::with(&gate, &gated, |p| {
                    let ok = p.shares.iter().all(|s| s.lets(u));
                    if !ok {
                        p.refused = Some(u.to_string());
                    }
                    ok
                })
        })
        .on_page_load(move |_, load| {
        let loading = matches!(load.event(), PageLoadEvent::Started);
        Panes::with(&events, &id, |p| *(if loading { &mut p.loads.started } else { &mut p.loads.finished }) += 1);
        let _ = events.emit("browser://page", json!({ "id": id, "url": load.url().as_str(), "loading": loading }));
    });
    let size = LogicalSize::new(rect.w.max(1.0), rect.h.max(1.0));
    window
        .add_child(builder, LogicalPosition::new(rect.x, rect.y), size)
        .map_err(|e| e.to_string())
}

/// The page pane `id` has open, if it has one: an agent may have opened it.
#[tauri::command]
pub async fn browser_page(app: AppHandle, id: String) -> Option<String> {
    view(&app, &id).ok()?.url().ok().map(|u| u.to_string())
}

/// Moves pane `id` over its rectangle again (resize, scroll, dock width).
#[tauri::command]
pub async fn browser_bounds(app: AppHandle, id: String, rect: Rect) -> Result<(), String> {
    // A pane behind another measures as nothing; its page keeps its size, since
    // an agent may be reading it.
    if rect.w < 1.0 || rect.h < 1.0 {
        return Ok(());
    }
    place(&view(&app, &id)?, &rect)
}

/// Shows or hides pane `id`: hidden whenever the pane is not in front.
#[tauri::command]
pub async fn browser_show(app: AppHandle, id: String, visible: bool) -> Result<(), String> {
    let v = view(&app, &id)?;
    Panes::with(&app, &id, |p| p.shown = visible);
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
    close(&app, &id)
}

/// The pane left the screen with its page open: closed, or only hidden while
/// the session's agent is using it.
#[tauri::command]
pub async fn browser_leave(app: AppHandle, id: String) -> Result<(), String> {
    let driven = Panes::with(&app, &id, |p| {
        p.shown = false;
        p.driven
    });
    if driven { view(&app, &id)?.hide().map_err(|e| e.to_string()) } else { close(&app, &id) }
}

/// The session is over: its agent's page goes, unless the person is on it.
pub fn over(app: &AppHandle, id: &str) {
    let gone = Panes::with(app, id, |p| std::mem::take(&mut p.driven) && !p.shown);
    if gone {
        close(app, id).ok();
    }
}

fn close(app: &AppHandle, id: &str) -> Result<(), String> {
    let name = label(id)?;
    Panes::forget(app, id);
    match app.get_webview(&name) {
        Some(v) => v.close().map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::{label, page};

    /// A Browser pane's page shares window `main`, so the capabilities must
    /// name the app's own webviews (`only_main`'s two), not its window.
    #[test]
    fn capabilities_name_the_apps_own_webviews_only() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("capabilities");
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            let cap: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
            assert!(cap.get("windows").is_none(), "{} names windows", path.display());
            assert!(cap.get("remote").is_none(), "{} grants remote URLs", path.display());
            assert_eq!(cap["webviews"], serde_json::json!(["main", "coach"]), "{}", path.display());
        }
    }

    #[test]
    fn ids_and_pages_are_checked() {
        assert_eq!(label("claude-code-33de0f").unwrap(), "browser-claude-code-33de0f");
        assert_eq!(label("agent:a").unwrap(), "browser-agent:a");
        for bad in ["", "a/b", "x y", "../main", "a:b", "agent:", "agent:agent:a"] {
            assert!(label(bad).is_err(), "{bad}");
        }
        assert!(page("https://example.com").is_ok());
        assert!(page("http://localhost:3000/x").is_ok());
        for bad in ["javascript:alert(1)", "file:///etc/passwd", "data:text/html,hi", "nope"] {
            assert!(page(bad).is_err(), "{bad}");
        }
    }
}
