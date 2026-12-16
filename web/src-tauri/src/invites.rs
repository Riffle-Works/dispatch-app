//! Team invite links (`dispatch-join:<team>@<home>#<secret>`, what the core's
//! `team.invite` makes). Opening one in a browser or a chat hands it to the
//! app: macOS sends it as an opened URL (the scheme is in Info.plist). The
//! page asks for a link that came before it was ready (`invite_take`), and
//! gets each later one as `invite://open`. Only the link goes to the page;
//! joining is the person's click on the Team page.

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, RunEvent, State};

const SCHEME: &str = "dispatch-join:";

/// The last link opened and not yet taken by the page.
#[derive(Default)]
pub struct Pending(Mutex<Option<String>>);

/// Whether `url` is a team invite link, and the link as the core reads it.
pub fn invite_of(url: &str) -> Option<String> {
    let link = url.trim();
    let rest = link.strip_prefix(SCHEME)?;
    let (place, secret) = rest.split_once('#')?;
    let (team, home) = place.split_once('@')?;
    let ok = !team.is_empty()
        && !home.is_empty()
        && !secret.is_empty()
        && !link.chars().any(char::is_whitespace);
    ok.then(|| link.to_owned())
}

/// Keeps an opened invite link and tells the page (if it is listening).
pub fn on_event(app: &AppHandle, event: &RunEvent) {
    #[cfg(target_os = "macos")]
    if let RunEvent::Opened { urls } = event {
        for link in urls.iter().filter_map(|u| invite_of(u.as_str())) {
            if let Some(p) = app.try_state::<Pending>() {
                *p.0.lock().expect("lock") = Some(link.clone());
            }
            app.emit("invite://open", &link).ok();
            if let Some(w) = app.get_webview_window("main") {
                w.show().ok();
                w.set_focus().ok();
            }
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, event);
}

/// The invite link opened and not yet taken, once.
#[tauri::command]
pub fn invite_take(pending: State<'_, Pending>) -> Option<String> {
    pending.0.lock().expect("lock").take()
}

#[cfg(test)]
mod tests {
    use super::invite_of;

    #[test]
    fn only_a_whole_invite_link_is_taken() {
        let link = "dispatch-join:tm-AbC123@https://app.dispatch.foo#c2VjcmV0";
        assert_eq!(invite_of(link).as_deref(), Some(link));
        assert_eq!(invite_of(&format!(" {link}\n")).as_deref(), Some(link));
        assert_eq!(
            invite_of("dispatch-join:tm-1@m-0a1b2c#abc").as_deref(),
            Some("dispatch-join:tm-1@m-0a1b2c#abc")
        );
        for bad in [
            "dispatch://task/p/APP-1",
            "dispatch-join:tm-1@home",
            "dispatch-join:tm-1#abc",
            "dispatch-join:@home#abc",
            "dispatch-join:tm-1@#abc",
            "dispatch-join:tm-1@home#",
            "dispatch-join:tm 1@home#abc",
        ] {
            assert_eq!(invite_of(bad), None, "{bad}");
        }
    }
}
