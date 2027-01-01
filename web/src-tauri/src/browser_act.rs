//! An agent's hand on its own page in its session's Browser pane: open, read, click, type,
//! scroll, screenshot and console. The core says an agent asked for something
//! (`browser.asked`, only an id); this takes it, does it in the webview the
//! person sees, and answers. All of it is here and none in the app's page,
//! whose timers macOS slows to a crawl when the window is behind others.
//!
//! A page's own words come back as data; nothing here gives a page a way to
//! call Dispatch (`browser::only_main` still refuses it).

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError, mpsc};
use std::time::{Duration, Instant};

use core_client::Client;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager, Webview};

use crate::browser::{AGENT, Loads, Panes, open_hidden, page, view};

const SCRIPT: &str = include_str!("browser_page.js");
/// How long a page has to start loading, and then to finish.
const START: Duration = Duration::from_secs(12);
const LOAD: Duration = Duration::from_secs(15);
/// How long after a click a page is given to start going somewhere.
const SETTLE: Duration = Duration::from_millis(500);
/// A little over what `browser_page.js` keeps to.
const MAX_TEXT: usize = 31_000;
const NOT_LOADED: &str = "the page did not load: is anything serving that address?";

/// The core's `Act` (`browser.take`).
#[derive(Debug, Deserialize)]
pub struct Act {
    action: String,
    url: Option<String>,
    #[serde(rename = "ref")]
    target: Option<String>,
    text: Option<String>,
    #[serde(default)]
    submit: bool,
    dy: Option<i64>,
}

/// The core's `Page` (`browser.answer`).
#[derive(Debug, Serialize)]
pub struct Page {
    pub url: String,
    title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    png: Option<String>,
}

/// One act at a time in each pane: an agent's calls may overlap.
#[derive(Default)]
pub struct Turns(Mutex<HashMap<String, Arc<Mutex<()>>>>);

/// Pane `id`'s turn: locked while its agent acts.
pub fn turn(app: &AppHandle, id: &str) -> Arc<Mutex<()>> {
    let turns = app.state::<Turns>();
    let mut all = turns.0.lock().unwrap_or_else(PoisonError::into_inner);
    all.entry(id.to_owned()).or_default().clone()
}

/// The pane of a session's page (`webviewId` in `panels/session/browser.ts`).
pub fn pane_id(session: &str) -> String {
    let keep = |c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | '-');
    session.chars().map(|c| if keep(c) { c } else { '_' }).collect()
}

/// The pane of a session's agent (`agentWebviewId` there), never the person's.
pub fn agent_pane(session: &str) -> String {
    format!("{AGENT}{}", pane_id(session))
}

/// Serves a `browser.asked`, on its own thread.
pub fn serve(app: &AppHandle, client: Arc<Client>, asked: &Value) {
    let (Some(ask), app) = (asked["ask"].as_str().map(str::to_owned), app.clone()) else {
        return;
    };
    std::thread::spawn(move || {
        // Another window took it, or the agent stopped waiting: not ours.
        let Ok(taken) = client.call("browser.take", &json!({ "ask": ask })) else {
            return;
        };
        let session = taken["session"].as_str().unwrap_or_default();
        let id = agent_pane(session);
        let turn = turn(&app, &id);
        let _turn = turn.lock().unwrap_or_else(PoisonError::into_inner);
        let done = serde_json::from_value::<Act>(taken["act"].clone())
            .map_err(|e| e.to_string())
            .and_then(|act| {
                // Before its first page opens, the pane joins the person's dock.
                if act.action == "open" && !Panes::with(&app, &id, |p| std::mem::replace(&mut p.driven, true)) {
                    app.emit("browser://driven", json!({ "session": session })).ok();
                }
                run(&app, &id, &act)
            });
        let answer = match done {
            Ok(page) => json!({ "ask": ask, "page": page }),
            Err(e) => json!({ "ask": ask, "error": e }),
        };
        client.call("browser.answer", &answer).ok();
    });
}

pub fn run(app: &AppHandle, id: &str, act: &Act) -> Result<Page, String> {
    if act.action == "open" {
        let url = page(act.url.as_deref().unwrap_or_default())?;
        let before = Panes::with(app, id, |p| {
            p.refused = None;
            p.loads
        });
        match view(app, id) {
            Ok(v) => v.navigate(url.clone()).map_err(|e| e.to_string())?,
            Err(_) => open_hidden(app, id, url.clone())?,
        }
        let v = view(app, id)?;
        arrive(app, id, &v, before, url.as_str())?;
        let now = about(&v, None)?;
        // WebKit leaves an empty page where it could not connect.
        return if now.url == "about:blank" { Err(NOT_LOADED.into()) } else { Ok(now) };
    }
    let v = view(app, id).map_err(|_| "no page is open: `open` one first".to_owned())?;
    let before = Panes::loads(app, id);
    match act.action.as_str() {
        "read" | "console" => {
            let got = ask(&v, &json!({ "do": act.action }))?;
            about(&v, got["text"].as_str().map(str::to_owned))
        }
        "screenshot" => {
            let png = snapshot(&v)?;
            about(&v, None).map(|p| Page { png: Some(png), ..p })
        }
        "reload" => {
            v.reload().map_err(|e| e.to_string())?;
            arrive(app, id, &v, before, "")?;
            about(&v, None)
        }
        "click" | "type" | "scroll" | "back" => {
            ask(
                &v,
                &json!({ "do": act.action, "ref": act.target, "text": act.text,
                         "submit": act.submit, "dy": act.dy.unwrap_or(600) }),
            )?;
            std::thread::sleep(SETTLE);
            finish(app, id, before);
            about(&v, None)
        }
        other => Err(format!("this app does not know `{other}`: update it")),
    }
}

/// Waits for a navigation to `url` to land; a page that never starts loading
/// is an error, since there is no page to read.
fn arrive(app: &AppHandle, id: &str, v: &Webview, before: Loads, url: &str) -> Result<(), String> {
    let since = Instant::now();
    while Panes::loads(app, id).started == before.started {
        // An anchor in the page that is open loads nothing.
        if url.contains('#') && since.elapsed() > SETTLE && about(v, None).is_ok_and(|p| p.url == url) {
            return Ok(());
        }
        if let Some(url) = Panes::with(app, id, |p| p.refused.take()) {
            return Err(format!("{url} stays closed while your person shares a sign-in next to it"));
        }
        if since.elapsed() > START {
            return Err(NOT_LOADED.into());
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    finish(app, id, before);
    Ok(())
}

/// Waits for a load that has started since `before`. A page still loading
/// after `LOAD` is used as it is: some never finish.
fn finish(app: &AppHandle, id: &str, before: Loads) {
    let since = Instant::now();
    loop {
        let now = Panes::loads(app, id);
        if now.started == before.started || now.finished > before.finished || since.elapsed() > LOAD {
            return;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// At most `most` characters: the script keeps to less, but the page could
/// have changed what it runs on.
fn cut(s: &str, most: usize) -> String {
    s.chars().take(most).collect()
}

fn about(v: &Webview, text: Option<String>) -> Result<Page, String> {
    let got = ask(v, &json!({ "do": "about" }))?;
    // The page could say it is anywhere, so its address is the webview's. An
    // empty page is taken at its word: the webview may have no address then.
    let url = if got["url"] == "about:blank" {
        "about:blank".to_owned()
    } else {
        v.url().map_err(|e| e.to_string())?.to_string()
    };
    let title = got["title"].as_str().unwrap_or_default();
    Ok(Page { url: cut(&url, 2_000), title: cut(title, 300), text: text.map(|t| cut(&t, MAX_TEXT)), png: None })
}

/// Runs `browser_page.js` in the page with `what`, as `{…}` or its error.
fn ask(v: &Webview, what: &Value) -> Result<Value, String> {
    let (tx, rx) = mpsc::channel();
    v.eval_with_callback(call(what), move |out| {
        let _ = tx.send(out);
    })
    .map_err(|e| e.to_string())?;
    let out = rx
        .recv_timeout(Duration::from_secs(8))
        .map_err(|_| "the page did not answer".to_owned())?;
    answer(&out)
}

/// The script's call. JSON is JavaScript, so what the agent typed can only
/// ever be a value in it.
fn call(what: &Value) -> String {
    format!("({SCRIPT})({what})")
}

/// The script answers a JSON string, which the webview quotes again.
fn answer(out: &str) -> Result<Value, String> {
    let inner: String = serde_json::from_str(out).map_err(|_| "the page did not answer".to_owned())?;
    let got: Value = serde_json::from_str(&inner).map_err(|e| e.to_string())?;
    match got["error"].as_str() {
        Some(e) => Err(e.to_owned()),
        None => Ok(got),
    }
}

/// The page as it is drawn, as a PNG in base64.
#[cfg(target_os = "macos")]
fn snapshot(v: &Webview) -> Result<String, String> {
    use block2::RcBlock;
    use objc2::AnyThread;
    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSImage};
    use objc2_foundation::{NSDataBase64EncodingOptions, NSDictionary, NSError};
    use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};

    fn png(image: *mut NSImage) -> Option<String> {
        // SAFETY: WebKit passes a live image, or null with an error.
        let image = unsafe { image.as_ref() }?;
        let tiff = image.TIFFRepresentation()?;
        let rep = NSBitmapImageRep::initWithData(NSBitmapImageRep::alloc(), &tiff)?;
        // SAFETY: the properties are empty, so none has a wrong type.
        let data = unsafe {
            rep.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())
        }?;
        Some(data.base64EncodedStringWithOptions(NSDataBase64EncodingOptions(0)).to_string())
    }

    let (tx, rx) = mpsc::channel();
    v.with_webview(move |p| {
        // SAFETY: on macOS the platform webview is a live WKWebView, and
        // `with_webview` runs this on the main thread.
        let Some((web, mtm)) = unsafe { p.inner().cast::<WKWebView>().as_ref() }.zip(MainThreadMarker::new())
        else {
            return;
        };
        let done = RcBlock::new(move |image: *mut NSImage, _: *mut NSError| {
            let _ = tx.send(png(image));
        });
        // SAFETY: a configuration made here, on the main thread, and a block
        // that owns all it uses.
        unsafe {
            let how = WKSnapshotConfiguration::new(mtm);
            // A hidden pane is never drawn, so do not wait for it to be.
            how.setAfterScreenUpdates(false);
            web.takeSnapshotWithConfiguration_completionHandler(Some(&how), &done);
        }
    })
    .map_err(|e| e.to_string())?;
    rx.recv_timeout(Duration::from_secs(8))
        .ok()
        .flatten()
        .ok_or_else(|| "the page could not be drawn".to_owned())
}

#[cfg(windows)]
fn snapshot(v: &Webview) -> Result<String, String> {
    use base64::Engine as _;
    crate::windows::snapshot(v).map(|png| base64::engine::general_purpose::STANDARD.encode(png))
}

#[cfg(not(any(target_os = "macos", windows)))]
fn snapshot(_: &Webview) -> Result<String, String> {
    Err("screenshots need macOS or Windows".into())
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::{answer, call, pane_id};

    #[test]
    fn what_a_page_says_is_kept_short() {
        assert_eq!(super::cut("héllo", 2), "hé");
        assert_eq!(super::cut("ok", 300), "ok");
    }

    #[test]
    fn a_sessions_pane_is_the_one_its_page_opens() {
        assert_eq!(pane_id("claude-code-33de0f"), "claude-code-33de0f");
        assert_eq!(pane_id("agent:me/a b"), "agent_me_a_b");
        assert_eq!(super::agent_pane("a/b"), "agent:a_b");
    }

    #[test]
    fn the_pages_answer_is_read_and_its_error_is_one() {
        assert_eq!(answer(r#""{\"text\":\"hi\"}""#).unwrap()["text"], "hi");
        assert_eq!(answer(r#""{\"error\":\"no e9\"}""#).unwrap_err(), "no e9");
        for bad in ["", "null", "undefined", "{}"] {
            assert!(answer(bad).is_err(), "{bad}");
        }
    }

    /// What is typed goes in as a value: quotes and script in it stay text.
    #[test]
    fn what_is_typed_cannot_become_script() {
        let js = call(&json!({ "do": "type", "text": "\"}); alert(1); (\"" }));
        assert!(js.ends_with(r#"({"do":"type","text":"\"}); alert(1); (\""})"#), "{js}");
    }
}
