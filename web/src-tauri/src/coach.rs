//! The spotlight coach (`web/src/onboarding/Coach.tsx`): a clear, click-through
//! window over the whole screen that dims everything but the macOS prompt or
//! the System Settings window it points at, and says what to click. Also what
//! the coach reads: each permission Dispatch uses and whether it is granted.
//!
//! Dispatch uses two: notifications (to say when an agent needs you) and,
//! for projects in Documents, Desktop, Downloads or iCloud Drive, Full Disk
//! Access. macOS grants both to the app it holds responsible for a process,
//! and a core this app starts (and every agent that core runs) is the app's.

#[cfg(any(not(windows), test))]
use std::{ffi::OsString, path::PathBuf};
use std::path::Path;
use std::process::Command;
#[cfg(not(windows))]
use std::process::Stdio;

use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, WebviewUrl, WebviewWindowBuilder};

const LABEL: &str = "coach";

/// What a permission reads as: `granted`, `denied`, `not_determined`, or
/// `unknown` when this build cannot tell (an unbundled dev build).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Grant {
    Granted,
    Denied,
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    NotDetermined,
    Unknown,
}

/// Each permission, and whether this is a bundled app (macOS only tracks
/// permissions for one; a dev build reads `unknown` for notifications).
/// `relaunch`: Full Disk Access arrived while this process ran, so only a
/// new process has it; this one (its scan of guarded folders) gets it on a
/// relaunch.
#[tauri::command]
pub async fn permissions_status(seen: tauri::State<'_, DiskSeen>) -> Result<Value, String> {
    let read = tauri::async_runtime::spawn_blocking(|| (mac::notifications(), full_disk_access()));
    let (notifications, disk) = read.await.unwrap_or((Grant::Unknown, Grant::Unknown));
    Ok(json!({
        "notifications": notifications,
        "fullDiskAccess": disk,
        "relaunch": seen.read(disk),
        "bundleId": mac::bundle_id(),
        "responsible": mac::responsible(),
    }))
}

/// Whether this process ever read Full Disk Access as not granted. macOS
/// gives a grant to new processes at once (the probe's `head` reads it the
/// next second) but never to one already running, which keeps the denial
/// until it quits.
#[derive(Default)]
pub struct DiskSeen(std::sync::atomic::AtomicBool);

impl DiskSeen {
    /// Notes a read; true when it is granted now but was not earlier.
    fn read(&self, now: Grant) -> bool {
        use std::sync::atomic::Ordering::Relaxed;
        if now != Grant::Granted {
            self.0.store(true, Relaxed);
            return false;
        }
        self.0.load(Relaxed)
    }
}

/// Asks macOS for a permission where it can ask (notifications: its prompt,
/// once). Returns what it reads as afterwards.
#[tauri::command]
pub async fn permission_request(app: AppHandle, kind: String) -> Result<Grant, String> {
    match kind.as_str() {
        "notifications" => match tauri::async_runtime::spawn_blocking(mac::request_notifications)
            .await
            .map_err(|e| e.to_string())?
        {
            Some(g) => Ok(g),
            // Unbundled: a first notification is all there is to do.
            None => crate::onboarding::notify_test(app).map(|()| Grant::Unknown),
        },
        other => Err(format!("macOS cannot ask for {other} from an app; open its pane")),
    }
}

/// The System Settings pane where a permission is turned on.
pub fn pane_url(kind: &str, bundle: Option<&str>) -> Option<String> {
    if cfg!(windows) {
        return (kind == "notifications").then(|| "ms-settings:notifications".into());
    }
    Some(match kind {
        "notifications" => match bundle {
            Some(id) => format!("x-apple.systempreferences:com.apple.Notifications-Settings.extension?id={id}"),
            None => "x-apple.systempreferences:com.apple.Notifications-Settings.extension".into(),
        },
        "full-disk-access" => "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles".into(),
        _ => return None,
    })
}

/// Opens System Settings at a permission's pane.
#[tauri::command]
pub fn settings_open(kind: String) -> Result<(), String> {
    let url = pane_url(&kind, mac::bundle_id().as_deref()).ok_or_else(|| format!("no pane for {kind}"))?;
    open(&url)
}

#[cfg(windows)]
use crate::windows::open;

#[cfg(not(windows))]
fn open(url: &str) -> Result<(), String> {
    Command::new("/usr/bin/open")
        .arg(url)
        .status()
        .map_err(|e| e.to_string())
        .and_then(|s| if s.success() { Ok(()) } else { Err(format!("open: {s}")) })
}

/// Shows the coach for `spec` (`{ kind, target: "banner" | "settings",
/// title, detail }`), making its window the first time. The page asks for
/// the hole's place itself (`coach_frame`), since windows move.
#[tauri::command]
pub fn coach_show(app: AppHandle, spec: Value) -> Result<(), String> {
    let win = match app.get_webview_window(LABEL) {
        Some(w) => w,
        None => WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("index.html#coach".into()))
            .title("Dispatch setup")
            .transparent(true)
            .decorations(false)
            .shadow(false)
            .resizable(false)
            .always_on_top(true)
            .visible_on_all_workspaces(true)
            .skip_taskbar(true)
            .focused(false)
            .visible(false)
            .build()
            .map_err(|e| e.to_string())?,
    };
    let screen = screen_for(&app, &spec);
    if let Some((x, y, w, h)) = screen {
        let _ = win.set_position(LogicalPosition::new(x, y));
        let _ = win.set_size(LogicalSize::new(w, h));
    }
    win.set_ignore_cursor_events(true).map_err(|e| e.to_string())?;
    win.emit_to(LABEL, "coach://spec", &spec).map_err(|e| e.to_string())?;
    win.show().map_err(|e| e.to_string())?;
    // A fresh window has no listener yet: the page also asks on load.
    app.state::<Spec>().set(spec);
    Ok(())
}

/// Hides the coach and brings the main window back to the front.
#[tauri::command]
pub fn coach_hide(app: AppHandle, focus: Option<bool>) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.hide();
    }
    app.state::<Spec>().set(Value::Null);
    if focus.unwrap_or(false)
        && let Some(main) = app.get_webview_window("main")
    {
        let _ = main.unminimize();
        let _ = main.set_focus();
    }
}

/// The spec the coach shows now, for its page's first load.
#[tauri::command]
pub fn coach_spec(spec: tauri::State<'_, Spec>) -> Value {
    spec.get()
}

/// Where the coach's hole goes now, in its window's own points: the System
/// Settings window, or the notification banner's place at the screen's top
/// right. `null` when System Settings has no window on screen.
#[tauri::command]
pub fn coach_frame(app: AppHandle, target: String) -> Value {
    let Some(win) = app.get_webview_window(LABEL) else {
        return Value::Null;
    };
    let scale = win.scale_factor().unwrap_or(1.0);
    let origin = win.outer_position().map(|p| p.to_logical::<f64>(scale)).unwrap_or_default();
    let size = win.outer_size().map(|s| s.to_logical::<f64>(scale)).unwrap_or_default();
    let hole = match target.as_str() {
        "banner" => Some(banner(origin.x, origin.y, size.width)),
        _ => mac::settings_window(),
    };
    match hole {
        Some(r) => json!({
            "x": r.0 - origin.x, "y": r.1 - origin.y, "width": r.2, "height": r.3,
            "screen": { "width": size.width, "height": size.height },
        }),
        None => Value::Null,
    }
}

/// The banner a new app's notification prompt arrives in: the main screen's
/// top right, under the menu bar, 344 by 64 points (with room for Options).
fn banner(x: f64, y: f64, width: f64) -> (f64, f64, f64, f64) {
    (x + width - 16.0 - 356.0, y + 34.0, 356.0, 84.0)
}

/// The screen to cover, in global points: the one System Settings is on
/// for a pane, else the main one (where notifications arrive).
fn screen_for(app: &AppHandle, spec: &Value) -> Option<(f64, f64, f64, f64)> {
    let monitors = app.available_monitors().ok()?;
    let logical = |m: &tauri::Monitor| {
        let s = m.scale_factor();
        let p = m.position().to_logical::<f64>(s);
        let z = m.size().to_logical::<f64>(s);
        (p.x, p.y, z.width, z.height)
    };
    let at = (spec["target"] == "settings").then(mac::settings_window).flatten();
    if let Some((x, y, w, h)) = at {
        let (cx, cy) = (x + w / 2.0, y + h / 2.0);
        if let Some(m) = monitors.iter().map(logical).find(|(mx, my, mw, mh)| {
            cx >= *mx && cx < mx + mw && cy >= *my && cy < my + mh
        }) {
            return Some(m);
        }
    }
    app.primary_monitor().ok().flatten().map(|m| logical(&m))
}

/// The coach's current spec, kept for its page's first load.
#[derive(Default)]
pub struct Spec(std::sync::Mutex<Value>);

impl Spec {
    fn set(&self, v: Value) {
        if let Ok(mut s) = self.0.lock() {
            *s = v;
        }
    }
    fn get(&self) -> Value {
        self.0.lock().map(|s| s.clone()).unwrap_or(Value::Null)
    }
}

/// Full Disk Access, read the one way an app can: whether a file only it
/// opens (the user's TCC database) can be read. `stat` works on it either
/// way; reading its first byte needs the grant. Read by a new process, since
/// a running one keeps the answer it got first (`DiskSeen`); that process
/// is this app's as macOS sees it, as the core and its agents are.
///
/// Checked on macOS 26 with an app signed as Dispatch (`foo.dispatch.Dispatch`,
/// team 6G9AQYBJ47) and granted: opened by Launch Services it reads the byte,
/// in-process and through `head`; started from a terminal, macOS checks the
/// terminal and both are refused. So the grant counts for a Dispatch that
/// Launch Services opened (Finder, the Dock, `open`, or Relaunch below).
/// Granted while such an app ran: `head` read it within 2 seconds, while
/// the app's own reads stayed refused.
///
/// Windows has no such permission: an app reads what its person can.
fn full_disk_access() -> Grant {
    if cfg!(windows) {
        return Grant::Granted;
    }
    let Some(home) = std::env::home_dir() else {
        return Grant::Unknown;
    };
    disk_probe(&home.join("Library/Application Support/com.apple.TCC/TCC.db"))
}

fn disk_probe(db: &Path) -> Grant {
    if !db.exists() {
        return Grant::Unknown;
    }
    match Command::new("/usr/bin/head").arg("-c").arg("1").arg(db).output() {
        Ok(o) if o.status.success() && !o.stdout.is_empty() => Grant::Granted,
        Ok(_) => Grant::Denied,
        Err(_) => Grant::Unknown,
    }
}

/// Quits and opens Dispatch again once this process is gone, so macOS
/// applies a permission it only gives a new process (Full Disk Access).
/// Setup resumes at its step (`onboarding.json`).
#[tauri::command]
pub fn app_relaunch(app: AppHandle) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    reopen(&exe)?;
    app.exit(0);
    Ok(())
}

#[cfg(windows)]
use crate::windows::relaunch as reopen;

#[cfg(not(windows))]
fn reopen(exe: &Path) -> Result<(), String> {
    let env: Vec<(String, String)> = std::env::vars().collect();
    let argv = relaunch_argv(mac::bundle_path().as_deref(), exe, &env);
    Command::new("/bin/sh")
        .arg("-c")
        .arg("while kill -0 \"$0\" 2>/dev/null; do sleep 0.1; done; exec \"$@\"")
        .arg(std::process::id().to_string())
        .args(argv)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(drop)
        .map_err(|e| format!("could not relaunch: {e}"))
}

/// What opens the new Dispatch. A bundle goes through Launch Services
/// (`open -n`: a new instance even if another Dispatch runs), so macOS
/// checks the app itself, as when opened from Finder; it keeps the
/// `DISPATCH_*` settings this launch had, except the one-shot
/// `DISPATCH_WELCOME`. An unbundled build is run again as is.
#[cfg(any(not(windows), test))]
fn relaunch_argv(bundle: Option<&Path>, exe: &Path, env: &[(String, String)]) -> Vec<OsString> {
    let Some(bundle) = bundle else {
        return vec![exe.into()];
    };
    let mut argv: Vec<OsString> = vec!["/usr/bin/open".into(), "-n".into()];
    for (k, v) in env {
        if k.starts_with("DISPATCH_") && k != "DISPATCH_WELCOME" {
            argv.push("--env".into());
            argv.push(format!("{k}={v}").into());
        }
    }
    argv.push(PathBuf::from(bundle).into());
    argv
}

#[cfg(target_os = "macos")]
mod mac {
    use std::ptr::NonNull;

    use block2::RcBlock;
    use objc2::runtime::{AnyObject, Bool};
    use objc2_core_foundation::CFArray;
    use objc2_core_graphics::{CGWindowListCopyWindowInfo, CGWindowListOption, kCGNullWindowID};
    use objc2_foundation::{NSArray, NSBundle, NSDictionary, NSError, NSNumber, NSString};
    use objc2_user_notifications::{
        UNAuthorizationOptions, UNAuthorizationStatus, UNNotificationSettings, UNUserNotificationCenter,
    };

    use super::Grant;

    /// This app's bundle id when it runs from an `.app` (the notification
    /// center throws for a bare binary, so nothing asks it then).
    pub fn bundle_id() -> Option<String> {
        bundle_path()?;
        NSBundle::mainBundle().bundleIdentifier().map(|s| s.to_string())
    }

    /// The `.app` this runs from; `None` for a bare binary (a dev build).
    pub fn bundle_path() -> Option<std::path::PathBuf> {
        let path = NSBundle::mainBundle().bundlePath().to_string();
        path.ends_with(".app").then(|| path.into())
    }

    fn center() -> Option<objc2::rc::Retained<UNUserNotificationCenter>> {
        bundle_id()?;
        Some(UNUserNotificationCenter::currentNotificationCenter())
    }

    /// What macOS says about notifications for this app. Blocks for the
    /// answer (at most 3 seconds), so it runs on a blocking thread.
    pub fn notifications() -> Grant {
        let Some(c) = center() else {
            return Grant::Unknown;
        };
        let (tx, rx) = std::sync::mpsc::sync_channel(1);
        let block = RcBlock::new(move |s: NonNull<UNNotificationSettings>| {
            let _ = tx.try_send(unsafe { s.as_ref() }.authorizationStatus());
        });
        c.getNotificationSettingsWithCompletionHandler(&block);
        match rx.recv_timeout(std::time::Duration::from_secs(3)) {
            Ok(s) if s == UNAuthorizationStatus::NotDetermined => Grant::NotDetermined,
            Ok(s) if s == UNAuthorizationStatus::Denied => Grant::Denied,
            Ok(_) => Grant::Granted,
            Err(_) => Grant::Unknown,
        }
    }

    /// Shows macOS's prompt if it was never answered; `None` when unbundled.
    pub fn request_notifications() -> Option<Grant> {
        let c = center()?;
        // The prompt waits on the person: the answer is read by polling.
        let block = RcBlock::new(|_ok: Bool, _e: *mut NSError| {});
        let opts = UNAuthorizationOptions::Alert | UNAuthorizationOptions::Sound | UNAuthorizationOptions::Badge;
        c.requestAuthorizationWithOptions_completionHandler(opts, &block);
        Some(notifications())
    }

    unsafe extern "C" {
        /// The process macOS checks privacy permissions against for `pid`:
        /// the app that started it, unless it disclaimed that. Exported by
        /// libSystem; what Terminal and Xcode's debugger rely on.
        fn responsibility_get_pid_responsible_for_pid(pid: libc::pid_t) -> libc::pid_t;
    }

    /// The app macOS checks Full Disk Access against for this window: itself
    /// when opened from Finder, else whatever started it (a terminal, an
    /// editor, Claude Code). `own` says which; `name` is what System
    /// Settings lists it as.
    pub fn responsible() -> Option<serde_json::Value> {
        let me = std::process::id() as libc::pid_t;
        let pid = unsafe { responsibility_get_pid_responsible_for_pid(me) };
        if pid <= 0 {
            return None;
        }
        let path = pid_path(pid)?;
        Some(serde_json::json!({ "own": pid == me, "name": app_name(&path), "path": path }))
    }

    fn pid_path(pid: i32) -> Option<String> {
        let mut buf = vec![0u8; 4096];
        let n = unsafe { libc::proc_pidpath(pid, buf.as_mut_ptr().cast(), buf.len() as u32) };
        (n > 0).then(|| String::from_utf8_lossy(&buf[..n as usize]).into_owned())
    }

    /// `/A/Foo.app/Contents/MacOS/foo` → `Foo`; a bare binary → its name.
    pub fn app_name(path: &str) -> String {
        let p = std::path::Path::new(path);
        p.ancestors()
            .find_map(|a| a.file_name()?.to_str()?.strip_suffix(".app").map(str::to_owned))
            .unwrap_or_else(|| p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default())
    }

    /// System Settings' frontmost window on screen, in global points
    /// (x, y, width, height). Window bounds need no permission to read.
    pub fn settings_window() -> Option<(f64, f64, f64, f64)> {
        let list = CGWindowListCopyWindowInfo(
            CGWindowListOption::OptionOnScreenOnly | CGWindowListOption::ExcludeDesktopElements,
            kCGNullWindowID,
        )?;
        // CFArray and NSArray are the same object (toll-free bridged).
        let ptr: *const CFArray = &*list;
        let windows: &NSArray<NSDictionary<NSString, AnyObject>> = unsafe { &*ptr.cast() };
        let num = |d: &NSDictionary<NSString, AnyObject>, k: &str| {
            d.objectForKey(&NSString::from_str(k))
                .and_then(|v| v.downcast::<NSNumber>().ok())
                .map(|n| n.as_f64())
        };
        for w in windows.iter() {
            let pid = num(&w, "kCGWindowOwnerPID")? as i32;
            if num(&w, "kCGWindowLayer") != Some(0.0) || !is_settings(pid) {
                continue;
            }
            let bounds = w
                .objectForKey(&NSString::from_str("kCGWindowBounds"))
                .and_then(|v| v.downcast::<NSDictionary>().ok())?;
            let b: &NSDictionary<NSString, AnyObject> = unsafe { &*(&*bounds as *const NSDictionary).cast() };
            let (x, y, wd, h) = (num(b, "X")?, num(b, "Y")?, num(b, "Width")?, num(b, "Height")?);
            if wd > 200.0 && h > 200.0 {
                return Some((x, y, wd, h));
            }
        }
        None
    }

    /// Whether a process is System Settings (by its path: its name on
    /// screen is translated).
    fn is_settings(pid: i32) -> bool {
        pid_path(pid).is_some_and(|p| p.contains("/System Settings.app/") || p.contains("/System Preferences.app/"))
    }
}

#[cfg(not(target_os = "macos"))]
mod mac {
    use super::Grant;
    /// Windows allows notifications until the person turns them off.
    #[cfg(windows)]
    pub fn notifications() -> Grant {
        if crate::windows::notifications_off() { Grant::Denied } else { Grant::Granted }
    }
    pub fn bundle_id() -> Option<String> {
        None
    }
    #[cfg(not(windows))]
    pub fn bundle_path() -> Option<std::path::PathBuf> {
        None
    }
    #[cfg(not(windows))]
    pub fn notifications() -> Grant {
        Grant::Unknown
    }
    pub fn request_notifications() -> Option<Grant> {
        cfg!(windows).then(notifications)
    }
    pub fn settings_window() -> Option<(f64, f64, f64, f64)> {
        None
    }
    pub fn responsible() -> Option<serde_json::Value> {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    fn only_notifications_have_a_page_in_windows_settings() {
        assert_eq!(pane_url("notifications", None).unwrap(), "ms-settings:notifications");
        assert!(pane_url("full-disk-access", None).is_none());
    }

    #[cfg(not(windows))]
    #[test]
    fn each_permission_opens_its_own_pane() {
        assert_eq!(
            pane_url("notifications", Some("foo.dispatch.Dispatch")).unwrap(),
            "x-apple.systempreferences:com.apple.Notifications-Settings.extension?id=foo.dispatch.Dispatch"
        );
        assert!(pane_url("full-disk-access", None).unwrap().ends_with("?Privacy_AllFiles"));
        assert!(pane_url("camera", None).is_none());
    }

    #[cfg(unix)]
    #[test]
    fn the_probe_reads_granted_denied_or_unknown_from_the_database() {
        use std::os::unix::fs::PermissionsExt as _;
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("TCC.db");
        assert_eq!(disk_probe(&db), Grant::Unknown, "missing");
        std::fs::write(&db, "SQLite format 3").unwrap();
        assert_eq!(disk_probe(&db), Grant::Granted, "readable");
        // What macOS does without the grant: stat works, reading is refused.
        std::fs::set_permissions(&db, std::fs::Permissions::from_mode(0o000)).unwrap();
        assert_eq!(disk_probe(&db), Grant::Denied, "there but unreadable");
        std::fs::write(dir.path().join("empty.db"), "").unwrap();
        assert_eq!(disk_probe(&dir.path().join("empty.db")), Grant::Denied, "read nothing");
    }

    #[test]
    fn a_grant_that_arrives_while_running_asks_for_a_relaunch() {
        let fresh = DiskSeen::default();
        assert!(!fresh.read(Grant::Granted), "granted from the start");
        let later = DiskSeen::default();
        assert!(!later.read(Grant::Denied));
        assert!(!later.read(Grant::Unknown));
        assert!(later.read(Grant::Granted), "denied, then granted");
        assert!(later.read(Grant::Granted), "still, until it quits");
    }

    #[test]
    fn a_bundle_relaunches_through_launch_services_with_its_settings() {
        let env = [
            ("DISPATCH_CORE_HOME".to_owned(), "/tmp/c".to_owned()),
            ("DISPATCH_WELCOME".to_owned(), "permissions".to_owned()),
            ("HOME".to_owned(), "/Users/x".to_owned()),
        ];
        let exe = Path::new("/Applications/Dispatch.app/Contents/MacOS/dispatch-app");
        let argv = relaunch_argv(Some(Path::new("/Applications/Dispatch.app")), exe, &env);
        assert_eq!(
            argv,
            ["/usr/bin/open", "-n", "--env", "DISPATCH_CORE_HOME=/tmp/c", "/Applications/Dispatch.app"]
                .map(OsString::from)
        );
        assert_eq!(relaunch_argv(None, exe, &env), [OsString::from(exe)], "a dev build runs itself again");
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn the_app_named_is_the_bundle_not_its_binary() {
        assert_eq!(mac::app_name("/Applications/Dispatch.app/Contents/MacOS/dispatch-app"), "Dispatch");
        assert_eq!(mac::app_name("/x/claude.app/Contents/MacOS/claude"), "claude");
        assert_eq!(mac::app_name("/usr/local/bin/tmux"), "tmux");
    }

    #[test]
    fn the_banner_sits_at_the_screens_top_right() {
        let (x, y, w, _) = banner(0.0, 0.0, 1512.0);
        assert_eq!(x + w, 1512.0 - 16.0);
        assert!(y > 24.0);
    }
}
