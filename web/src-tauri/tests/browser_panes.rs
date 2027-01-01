//! What an agent's page can see of the person's sign-ins, in real webviews
//! against a page served here. The app has no bundle id, so its cookies are
//! this test's own and never the person's.
#![allow(dead_code, unused_imports)]

#[path = "../src/browser.rs"]
mod browser;
#[path = "../src/browser_act.rs"]
mod browser_act;
#[path = "../src/browser_share.rs"]
mod browser_share;

use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::panic::{AssertUnwindSafe, catch_unwind};

use serde_json::{Value, json};
use tauri::async_runtime::block_on;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

/// `/login?<who>` signs in until this process ends, `/to?<url>` redirects, and every page says its cookies.
fn serve() -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            std::thread::spawn(move || {
                let mut lines = BufReader::new(&stream).lines().map_while(Result::ok);
                let first = lines.next().unwrap_or_default();
                let path = first.split(' ').nth(1).unwrap_or("/").to_owned();
                let cookies = lines
                    .take_while(|l| !l.is_empty())
                    .find_map(|l| l.to_lowercase().starts_with("cookie:").then(|| l[7..].trim().to_owned()))
                    .unwrap_or_else(|| "none".into());
                let (status, more) = match path.split_once('?') {
                    Some(("/to", url)) => ("302 Found", format!("Location: {url}\r\n")),
                    Some(("/login", who)) => ("200 OK", format!("Set-Cookie: {who}=secret; HttpOnly; Path=/\r\n")),
                    _ => ("200 OK", String::new()),
                };
                let body = format!("<title>t</title><p>cookies: {cookies}</p>");
                let _ = (&stream).write_all(
                    format!(
                        "HTTP/1.1 {status}\r\n{more}Content-Type: text/html\r\nCache-Control: no-store\r\n\
                         Content-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    )
                    .as_bytes(),
                );
            });
        }
    });
    port
}

fn act(app: &AppHandle, pane: &str, what: Value) -> Result<browser_act::Page, String> {
    browser_act::run(app, pane, &serde_json::from_value(what).unwrap())
}

/// Opens `url` as the agent of `pane`, and reads it.
fn sees(app: &AppHandle, pane: &str, url: &str) -> Result<String, String> {
    act(app, pane, json!({ "action": "open", "url": url }))?;
    act(app, pane, json!({ "action": "read" })).map(|p| p.text.unwrap_or_default())
}

/// The person opens `url` in their own pane.
fn person(app: &AppHandle, session: &str, url: &str) {
    let rect = serde_json::from_value(json!({ "x": 0.0, "y": 0.0, "w": 400.0, "h": 300.0 })).unwrap();
    let id = browser_act::pane_id(session);
    let before = browser::Panes::loads(app, &id).finished;
    block_on(browser::browser_open(app.clone(), id.clone(), url.into(), rect)).unwrap();
    for _ in 0..200 {
        if browser::Panes::loads(app, &id).finished > before {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    panic!("{url} did not load");
}

const SIGNED_OUT: &str = "cookies: none";
const SIGNED_IN: &str = "cookies: sid=secret";

fn agent(session: &str) -> String {
    browser_act::agent_pane(session)
}

fn said(app: &AppHandle, pane: &str) -> String {
    act(app, pane, json!({ "action": "read" })).unwrap().text.unwrap_or_default()
}

/// The page reloads by itself after a share: waits for what it says then.
fn comes_to_say(app: &AppHandle, pane: &str, what: &str) {
    for _ in 0..100 {
        if act(app, pane, json!({ "action": "read" })).is_ok_and(|p| p.text.as_deref() == Some(what)) {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    }
    panic!("{pane} says {:?}, not {what:?}", said(app, pane));
}

fn an_agent_does_not_see_the_persons_sign_in(app: &AppHandle) {
    let site = format!("http://localhost:{}", serve());
    person(app, "a", &format!("{site}/login?sid"));
    assert_eq!(sees(app, &agent("a"), &site).unwrap(), SIGNED_OUT, "its own session's");
    assert_eq!(sees(app, &agent("b"), &site).unwrap(), SIGNED_OUT, "another session's");
    person(app, "a", &site);
    assert_eq!(said(app, &browser_act::pane_id("a")), SIGNED_IN, "the person's own");
}

fn an_agent_signs_in_to_a_dev_server_for_itself(app: &AppHandle) {
    let site = format!("http://localhost:{}", serve());
    act(app, &agent("dev"), json!({ "action": "open", "url": format!("{site}/login?devs") })).unwrap();
    assert_eq!(sees(app, &agent("dev"), &site).unwrap(), "cookies: devs=secret");
    assert_eq!(sees(app, &agent("dev2"), &site).unwrap(), SIGNED_OUT, "another agent's");
    person(app, "dev", &site);
    assert!(!said(app, &browser_act::pane_id("dev")).contains("devs"), "the person's");
}

fn a_sign_in_is_shared_with_one_session_for_one_site(app: &AppHandle) {
    let (port, next) = (serve(), serve());
    let (site, other) = (format!("http://localhost:{port}"), format!("http://127.0.0.1:{port}"));
    person(app, "a", &format!("{site}/login?sid"));
    person(app, "a", &format!("{other}/login?sid"));

    let a = agent("one");
    assert_eq!(sees(app, &a, &site).unwrap(), SIGNED_OUT);
    assert_eq!(browser_share::share(app, &a, |_| Ok(false)), Ok(None));
    std::thread::sleep(std::time::Duration::from_millis(300));
    assert_eq!(sees(app, &a, &site).unwrap(), SIGNED_OUT, "the person said no");

    browser_share::share(app, &a, |_| Ok(true)).unwrap().unwrap();
    comes_to_say(app, &a, SIGNED_IN);
    assert_eq!(sees(app, &agent("two"), &site).unwrap(), SIGNED_OUT, "another session");
    assert_eq!(sees(app, &a, &other).unwrap(), SIGNED_OUT, "another site");
    assert_eq!(sees(app, &a, &format!("{site}/to?{other}")).unwrap(), SIGNED_OUT, "redirected to another site");
    let port_next = format!("http://localhost:{next}/");
    for url in [port_next.clone(), format!("{site}/to?{port_next}")] {
        let e = sees(app, &a, &url).unwrap_err();
        assert!(e.contains("stays closed"), "another port: {e}");
    }
    assert_eq!(sees(app, &a, &site).unwrap(), SIGNED_IN, "still shared");

    // A second site keeps the first.
    sees(app, &a, &other).unwrap();
    browser_share::share(app, &a, |_| Ok(true)).unwrap().unwrap();
    comes_to_say(app, &a, SIGNED_IN);
    assert_eq!(sees(app, &a, &site).unwrap(), SIGNED_IN, "both");

    browser_share::unshare(app, &a).unwrap();
    comes_to_say(app, &a, SIGNED_OUT);

    // The agent goes next door while the person reads the question.
    browser_share::share(app, &a, |_| {
        act(app, &a, json!({ "action": "open", "url": port_next })).unwrap();
        Ok(true)
    })
    .unwrap();
    comes_to_say(app, &a, SIGNED_IN);
    assert_eq!(act(app, &a, json!({ "action": "read" })).unwrap().url, format!("{site}/"), "the page agreed to");
    browser_share::unshare(app, &a).unwrap();
    comes_to_say(app, &a, SIGNED_OUT);

    // Closing the page ends it, too.
    browser_share::share(app, &a, |_| Ok(true)).unwrap().unwrap();
    comes_to_say(app, &a, SIGNED_IN);
    block_on(browser::browser_close(app.clone(), a.clone())).unwrap();
    assert_eq!(sees(app, &a, &site).unwrap(), SIGNED_OUT, "after its page closed");
    let mine = browser_act::pane_id("a");
    assert!(browser_share::share(app, &mine, |_| Ok(true)).is_err(), "a person's pane");
}

fn main() {
    let cases: &[(&str, fn(&AppHandle))] = &[
        ("an_agent_does_not_see_the_persons_sign_in", an_agent_does_not_see_the_persons_sign_in),
        ("an_agent_signs_in_to_a_dev_server_for_itself", an_agent_signs_in_to_a_dev_server_for_itself),
        ("a_sign_in_is_shared_with_one_session_for_one_site", a_sign_in_is_shared_with_one_session_for_one_site),
    ];
    tauri::Builder::default()
        .setup(move |app| {
            app.manage(browser::Panes::default());
            app.manage(browser_act::Turns::default());
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External("about:blank".parse().unwrap()))
                .visible(false)
                .build()?;
            let app = app.handle().clone();
            std::thread::spawn(move || {
                let mut failed = 0;
                for (name, case) in cases {
                    let ok = catch_unwind(AssertUnwindSafe(|| case(&app))).is_ok();
                    println!("test {name} ... {}", if ok { "ok" } else { "FAILED" });
                    failed += i32::from(!ok);
                }
                println!("test result: {} passed; {failed} failed", cases.len() as i32 - failed);
                std::process::exit(i32::from(failed > 0));
            });
            Ok(())
        })
        .run(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
}
