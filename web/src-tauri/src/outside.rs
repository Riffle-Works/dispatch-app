//! Links that leave the app (Linear's sign-in, docs, pull requests) open in
//! the person's browser. A Tauri webview does nothing with `window.open` or
//! `target="_blank"`, so the page asks for `open_url` instead.

#[cfg(not(windows))]
use std::process::Command;

use tauri::Url;

/// The URL `open` is given: http and https only, so a page can never ask
/// macOS to open a file or launch an app through it.
fn outside(url: &str) -> Result<Url, String> {
    let u = Url::parse(url).map_err(|e| format!("not a link: {e}"))?;
    match u.scheme() {
        "http" | "https" => Ok(u),
        other => Err(format!("will not open {other}: links")),
    }
}

/// Opens `url` in the default browser.
#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    let u = outside(&url)?;
    open(u.as_str())
}

#[cfg(windows)]
use crate::windows::open;

#[cfg(not(windows))]
fn open(url: &str) -> Result<(), String> {
    Command::new("/usr/bin/open")
        .arg(url)
        .status()
        .map_err(|e| e.to_string())
        .and_then(|s| {
            if s.success() {
                Ok(())
            } else {
                Err(format!("open: {s}"))
            }
        })
}

#[cfg(test)]
mod tests {
    use super::outside;

    #[test]
    fn opens_web_links_only() {
        assert!(outside("https://linear.app/oauth/authorize?client_id=x").is_ok());
        assert!(outside("http://127.0.0.1:5179/").is_ok());
        for bad in [
            "file:///etc/passwd",
            "x-apple.systempreferences:foo",
            "javascript:alert(1)",
            "/Applications/Calculator.app",
            "",
        ] {
            assert!(outside(bad).is_err(), "{bad}");
        }
    }
}
