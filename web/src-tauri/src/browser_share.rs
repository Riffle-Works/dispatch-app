//! Lending an agent the person's sign-in to one site. An agent's page keeps
//! its own cookies and starts signed out (`browser::add`); here the person's
//! cookies for the site it is on are copied in, as cookies of that host alone,
//! so a redirect anywhere else arrives signed out.
//!
//! The question is macOS's own dialog, asked from here: a panel file an agent
//! wrote runs in the app's page, and could press any button drawn there.

use std::sync::{PoisonError, mpsc};
use std::time::Duration;

use cookie::{Cookie, SameSite};
use tauri::{AppHandle, Manager, Url, Webview};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons};

use crate::browser::{AGENT, Panes, open_hidden, view};
use crate::browser_act::turn;

/// A site the person shared: one scheme, host and port.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Site {
    origin: String,
    host: String,
    /// It is a name at the usual port. Cookies ignore ports, so one of another
    /// port, or of this Mac, would bring its neighbours' sign-ins with it.
    alone: bool,
}

impl Site {
    fn of(url: &Url) -> Result<Site, String> {
        match url.host_str() {
            Some(host) if matches!(url.scheme(), "http" | "https") => {
                let name = url.domain().is_some_and(|d| family(d).rsplit('.').next() != Some("localhost"));
                let alone = name && url.port().is_none();
                Ok(Site { origin: url.origin().ascii_serialization(), host: host.to_owned(), alone })
            }
            _ => Err("no page is open".into()),
        }
    }

    /// Whether the page may go to `url` while this site is shared. Cookies
    /// ignore ports, and the site may set new ones for all its subdomains, so
    /// its neighbours are closed rather than opened half signed in. Without a
    /// list of public suffixes `a.co.uk` and `b.co.uk` count as neighbours.
    pub fn lets(&self, url: &Url) -> bool {
        let Some(host) = url.host_str() else { return true };
        self.origin == url.origin().ascii_serialization() || family(&self.host) != family(host)
    }
}

/// A name's last two labels; an IP address whole.
fn family(host: &str) -> &str {
    let host = host.trim_end_matches('.');
    if host.starts_with('[') || host.parse::<std::net::Ipv4Addr>().is_ok() {
        return host;
    }
    host.rmatch_indices('.').nth(1).map_or(host, |(at, _)| &host[at + 1..])
}

/// A cookie, with its domain as WebKit has it: a leading dot takes in the
/// subdomains. `Cookie::domain` hides the dot.
#[derive(Clone)]
struct Held {
    domain: String,
    cookie: Cookie<'static>,
}

/// The cookies `site` would be sent, made its own: that host alone, and over
/// https alone when it is an https site.
fn lend(held: &[Held], site: &Site) -> Vec<Cookie<'static>> {
    let https = site.origin.starts_with("https:");
    let sent = |h: &&Held| {
        let sent = match h.domain.strip_prefix('.') {
            Some(over) => site.host == over || site.host.ends_with(&h.domain),
            None => site.host == h.domain,
        };
        sent && (https || !h.cookie.secure().unwrap_or(false))
    };
    let mut held: Vec<Held> = held.iter().filter(sent).cloned().collect();
    // The closest domain's wins where two have one name.
    held.sort_by_key(|h| h.domain.len());
    held.into_iter()
        .map(|h| {
            let mut c = h.cookie;
            c.set_domain(site.host.clone());
            c.set_secure(https.then_some(true));
            c
        })
        .collect()
}

/// Every cookie in the store of `v`. No expiry: an agent's store ends with its
/// page.
#[cfg(target_os = "macos")]
fn jar(v: &Webview) -> Result<Vec<Held>, String> {
    use std::ptr::NonNull;

    use block2::RcBlock;
    use objc2_foundation::{NSArray, NSHTTPCookie};
    use objc2_web_kit::WKWebView;

    fn held(c: &NSHTTPCookie) -> Held {
        let mut cookie = Cookie::new(c.name().to_string(), c.value().to_string());
        cookie.set_path(c.path().to_string());
        cookie.set_secure(c.isSecure());
        if c.isHTTPOnly() {
            cookie.set_http_only(true);
        }
        match c.sameSitePolicy().map(|p| p.to_string()).as_deref() {
            Some("lax") => cookie.set_same_site(SameSite::Lax),
            Some("strict") => cookie.set_same_site(SameSite::Strict),
            _ => {}
        }
        Held { domain: c.domain().to_string(), cookie }
    }

    let (tx, rx) = mpsc::channel();
    v.with_webview(move |p| {
        // SAFETY: on macOS the platform webview is a live WKWebView, and
        // `with_webview` runs this on the main thread.
        let Some(web) = (unsafe { p.inner().cast::<WKWebView>().as_ref() }) else {
            return;
        };
        let done = RcBlock::new(move |all: NonNull<NSArray<NSHTTPCookie>>| {
            // SAFETY: WebKit passes a live array.
            let all = unsafe { all.as_ref() };
            let _ = tx.send(all.to_vec().iter().map(|c| held(c)).collect());
        });
        // SAFETY: on the main thread, with a block that owns all it uses.
        unsafe { web.configuration().websiteDataStore().httpCookieStore().getAllCookies(&done) };
    })
    .map_err(|e| e.to_string())?;
    rx.recv_timeout(Duration::from_secs(8)).map_err(|_| "the cookies could not be read".to_owned())
}

#[cfg(not(target_os = "macos"))]
fn jar(_: &Webview) -> Result<Vec<Held>, String> {
    Err("sharing a sign-in needs macOS".into())
}

/// Lends the agent of pane `id` the person's sign-in to the site it has open,
/// if `agreed` says they agreed to that site. Answers the page's address, or
/// nothing when they did not.
pub fn share(
    app: &AppHandle,
    id: &str,
    agreed: impl FnOnce(&Site) -> Result<bool, String>,
) -> Result<Option<String>, String> {
    let url = agents_page(app, id)?;
    let site = Site::of(&url)?;
    if lend(&yours(app)?, &site).is_empty() {
        return Err(format!("You are not signed in to {} on your side.", site.host));
    }
    if !agreed(&site)? {
        return Ok(None);
    }
    reopen(app, id, url, |shares| {
        shares.retain(|s| *s != site);
        shares.push(site);
    })
    .map(Some)
}

/// Takes back all that was shared with pane `id`. Answers the page's address.
pub fn unshare(app: &AppHandle, id: &str) -> Result<String, String> {
    let url = agents_page(app, id)?;
    reopen(app, id, url, Vec::clear)
}

fn agents_page(app: &AppHandle, id: &str) -> Result<Url, String> {
    if !id.starts_with(AGENT) {
        return Err("only an agent's page is shared with".into());
    }
    view(app, id)?.url().map_err(|e| e.to_string())
}

/// The cookies of the app's own store, where the person's panes keep theirs.
fn yours(app: &AppHandle) -> Result<Vec<Held>, String> {
    jar(&app.get_webview("main").ok_or("no main window")?)
}

/// Opens an agent's page again at `url` with what is shared changed, in a new
/// store with only the shared sign-ins in it. A new page, since the agent may
/// have gone next door while the person read the question.
fn reopen(app: &AppHandle, id: &str, url: Url, change: impl FnOnce(&mut Vec<Site>)) -> Result<String, String> {
    let turn = turn(app, id);
    let _turn = turn.lock().unwrap_or_else(PoisonError::into_inner);
    let held = yours(app)?;
    view(app, id)?.close().map_err(|e| e.to_string())?;
    let shares = Panes::with(app, id, |p| {
        change(&mut p.shares);
        p.shares.clone()
    });
    open_hidden(app, id, url.clone())?;
    let agents = view(app, id)?;
    for c in shares.iter().flat_map(|s| lend(&held, s)) {
        agents.set_cookie(c).map_err(|e| e.to_string())?;
    }
    if !shares.is_empty() {
        agents.navigate(url.clone()).map_err(|e| e.to_string())?;
    }
    Ok(url.into())
}

/// Whether the person agrees, where a yes would mean this site alone.
fn consent(site: &Site, ask: impl FnOnce() -> bool) -> Result<bool, String> {
    if !site.alone {
        return Err("A local site, or one with a port, can’t be shared. Sign in here instead.".into());
    }
    Ok(ask())
}

fn ask(app: &AppHandle, id: &str, site: &Site) -> bool {
    let Some(window) = app.get_window("main") else { return false };
    let session = id.strip_prefix(AGENT).unwrap_or(id);
    app.dialog()
        .message(format!("The agent in {session} can act as you there until its page closes."))
        .title(format!("Share your sign-in to {}?", site.origin))
        .buttons(MessageDialogButtons::OkCancelCustom("Share".into(), "Don’t Share".into()))
        .parent(&window)
        .blocking_show()
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

/// Asks the person to share the site pane `id` has open. Its page is a new one
/// then, and this its address.
#[tauri::command]
pub async fn browser_share(app: AppHandle, id: String) -> Result<Option<String>, String> {
    blocking(move || share(&app, &id, |site| consent(site, || ask(&app, &id, site)))).await
}

#[tauri::command]
pub async fn browser_unshare(app: AppHandle, id: String) -> Result<String, String> {
    blocking(move || unshare(&app, &id)).await
}

/// The sites shared with pane `id`.
#[tauri::command]
pub async fn browser_shared(app: AppHandle, id: String) -> Vec<String> {
    Panes::with(&app, &id, |p| p.shares.iter().map(|s| s.origin.clone()).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn site(url: &str) -> Site {
        Site::of(&url.parse().unwrap()).unwrap()
    }

    fn held(domain: &str, name: &str, secure: bool) -> Held {
        let mut cookie = Cookie::new(name.to_owned(), domain.to_owned());
        cookie.set_secure(secure);
        Held { domain: domain.into(), cookie }
    }

    fn lent(all: Vec<Held>, url: &str) -> Vec<String> {
        lend(&all, &site(url)).iter().map(|c| c.name().to_owned()).collect()
    }

    #[test]
    fn only_the_sites_own_cookies_are_lent() {
        let all = || {
            vec![
                held("app.example.com", "own", false),
                held(".example.com", "over", false),
                held("example.com", "parent", false),
                held("mail.example.com", "sibling", false),
                held(".ample.com", "lookalike", false),
                held("other.org", "other", false),
            ]
        };
        assert_eq!(lent(all(), "https://app.example.com/x"), ["over", "own"]);
        assert_eq!(lent(all(), "https://example.com"), ["parent", "over"]);
        assert_eq!(lent(all(), "https://notexample.com"), [""; 0]);
    }

    #[test]
    fn a_lent_cookie_is_that_hosts_alone_and_stays_on_https() {
        let c = lend(&[held(".example.com", "s", false)], &site("https://app.example.com")).remove(0);
        assert_eq!(c.domain(), Some("app.example.com"));
        assert_eq!(c.secure(), Some(true));
        assert_eq!(lent(vec![held("example.com", "s", true)], "http://example.com"), [""; 0]);
    }

    #[test]
    fn the_closest_domains_cookie_wins() {
        let all = vec![held("app.example.com", "s", false), held(".example.com", "s", false)];
        assert_eq!(lend(&all, &site("https://app.example.com")).last().unwrap().value(), "app.example.com");
    }

    #[test]
    fn a_host_whose_ports_share_sign_ins_is_never_asked_about() {
        for no in ["http://localhost:3000", "http://localhost", "http://a.localhost", "http://localhost./", "http://127.0.0.1", "https://example.com:8443"] {
            assert!(consent(&site(no), || panic!("asked about {no}")).is_err(), "{no}");
        }
        assert_eq!(consent(&site("https://example.com"), || true), Ok(true));
        assert_eq!(consent(&site("https://example.com:443"), || false), Ok(false));
    }

    #[test]
    fn a_shared_sites_neighbours_are_closed() {
        let s = site("https://app.example.com/x");
        for ok in ["https://app.example.com/y", "https://other.org", "http://localhost:3000", "about:blank"] {
            assert!(s.lets(&ok.parse().unwrap()), "{ok}");
        }
        for no in [
            "http://app.example.com",
            "https://app.example.com:8443",
            "https://app.example.com./",
            "https://mail.example.com",
            "https://example.com",
        ] {
            assert!(!s.lets(&no.parse().unwrap()), "{no}");
        }
        let dev = site("http://127.0.0.1:3000");
        assert!(!dev.lets(&"http://127.0.0.1:4000".parse().unwrap()));
        assert!(dev.lets(&"http://10.1.0.1:3000".parse().unwrap()));
    }
}
