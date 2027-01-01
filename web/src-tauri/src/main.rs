//! Dispatch's window: a Tauri webview over the same crates the GPUI window
//! used. `feed` follows the core (find or start it, mirror its state, push
//! changes to the webview), `panels` serves panels kept as files in the app
//! folder, `settings` is `app-core`'s settings.json, `terminals` streams a
//! terminal's output on its own connection, `updates` is the 1.0.2
//! updater, `hub` lists and installs what dispatch.foo/hub reviewed, `outside` opens links in the browser, `onboarding` is the
//! first-run welcome's host side, `coach` its spotlight over macOS's prompts and `setup` what it
//! offers to import, `invites` hands the page a team invite link opened
//! elsewhere, `place` says which machine Dispatch runs on. The webview is
//! hidden until its first view with data is laid out, so the window never shows a blank or half-drawn page.

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod asks;
mod attachments;
mod browser;
mod browser_act;
mod browser_share;
mod coach;
mod feed;
mod files;
mod hub;
mod invites;
mod onboarding;
mod outside;
mod panels;
mod place;
mod settings;
mod setup;
mod terminals;
mod updates;
#[cfg(windows)]
mod windows;

use std::sync::{Arc, OnceLock};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use app_core::home::AppHome;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

/// When the process started, for the start-up numbers.
static STARTED: OnceLock<Instant> = OnceLock::new();
static SHOWN: AtomicBool = AtomicBool::new(false);

/// Ms since the process started: since `DISPATCH_T0` (epoch ms, set by the
/// launcher, so dyld and macOS's launch checks count), else since `main`.
fn since_start() -> u128 {
    let epoch = || {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_millis())
    };
    match std::env::var("DISPATCH_T0")
        .ok()
        .and_then(|t| t.parse::<u128>().ok())
    {
        Some(t0) => epoch().saturating_sub(t0),
        None => STARTED.get().map_or(0, |s| s.elapsed().as_millis()),
    }
}

/// With `DISPATCH_TIMING` set, prints a start-up milestone.
fn mark(what: &str) {
    if std::env::var_os("DISPATCH_TIMING").is_some() {
        println!(
            "dispatch-app: {what} at {} ms after process start",
            since_start()
        );
    }
}

fn show(app: &AppHandle) {
    if SHOWN.swap(true, Ordering::SeqCst) {
        return;
    }
    if let Some(w) = app.get_webview_window("main") {
        w.show().ok();
        w.set_focus().ok();
    }
}

/// The webview drew a milestone frame; on `interactive` the window shows.
/// With `DISPATCH_TIMING` set, prints the time (for `scripts/measure.py`).
#[tauri::command]
fn ready(app: AppHandle, what: String) -> u64 {
    let ms = u64::try_from(since_start()).unwrap_or(u64::MAX);
    if what == "interactive" {
        show(&app);
    }
    mark(&what);
    ms
}

/// A measurement the webview took (`DISPATCH_BENCH`): printed, then the app quits.
#[tauri::command]
fn bench_report(app: AppHandle, report: Value) {
    println!("bench {report}");
    if std::env::var_os("DISPATCH_BENCH_STAY").is_none() {
        app.exit(0);
    }
}

/// How this launch should open, for measuring and screenshots:
/// `DISPATCH_BENCH`, `DISPATCH_VIEW` (a panel name), `DISPATCH_THEME`
/// (`light`, `dark`), `DISPATCH_BOARD` (`<project id or name>:<list|columns>`),
/// `DISPATCH_WELCOME` (a step of the welcome to open on, for its screenshots).
#[tauri::command]
fn launch_options() -> Value {
    let var = |k: &str| std::env::var(k).ok();
    json!({
        "bench": var("DISPATCH_BENCH"),
        "view": var("DISPATCH_VIEW"),
        "theme": var("DISPATCH_THEME"),
        "board": var("DISPATCH_BOARD"),
        "welcome": var("DISPATCH_WELCOME"),
        "version": env!("CARGO_PKG_VERSION"),
    })
}

/// Windows draws an app's menu inside its window, where this one has nothing
/// to offer: WebView2 does copy, paste and undo itself.
#[cfg(windows)]
fn menu(_: &tauri::App) -> tauri::Result<()> {
    Ok(())
}

/// The menu bar, set once the app has launched. Tauri's default menu is set
/// before launch, and AppKit then adds the text-input items (Writing Tools,
/// Dictation, Emoji) to its Edit menu inside `finishLaunching`, loading
/// frameworks on the main thread first: the biggest part of start-up on an
/// Intel Mac. Set afterwards, the same items arrive without blocking launch.
/// The Edit menu is what makes ⌘C, ⌘V and ⌘Z work in the page's text fields.
#[cfg(not(windows))]
fn menu(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{MenuBuilder, SubmenuBuilder};
    let dispatch = SubmenuBuilder::new(app, "Dispatch")
        .about(None)
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;
    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let window = SubmenuBuilder::new(app, "Window")
        .minimize()
        .fullscreen()
        .close_window()
        .build()?;
    app.set_menu(
        MenuBuilder::new(app)
            .items(&[&dispatch, &edit, &window])
            .build()?,
    )?;
    Ok(())
}

fn main() {
    STARTED.get_or_init(Instant::now);
    mark("main");
    #[cfg(windows)]
    windows::wait_for_last();
    let home = AppHome::from_env();
    for line in [
        home.moved_notice(),
        core_client::CorePaths::from_env().moved_notice(),
    ]
    .into_iter()
    .flatten()
    {
        eprintln!("dispatch-app: {line}");
    }
    std::fs::create_dir_all(&home.root).ok();
    let core_bin = settings::core_bin(&home);
    mark("builder");

    let builder = tauri::Builder::default();
    // First of the plugins: a second Dispatch hands over its arguments and
    // quits before it starts anything. macOS does this itself.
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _| {
        windows::front(app);
        invites::on_args(app, &args);
    }));
    builder
        .enable_macos_default_menu(false)
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(move |app| {
            mark("setup");
            menu(app)?;
            let handle = app.handle().clone();
            // Before the feed: an agent may ask as soon as it starts.
            app.manage(browser::Panes::default());
            app.manage(browser_act::Turns::default());
            let chosen = Arc::new(place::Chosen::from_settings(&home, core_bin.as_deref()));
            app.manage(feed::Core::start(&handle, &chosen));
            app.manage(chosen);
            let p = panels::Panels::new(&home);
            panels::watch(handle.clone(), p.dir.clone());
            app.manage(p);
            app.manage(settings::Prefs::new(&home));
            app.manage(hub::Hub { home: home.clone() });
            app.manage(onboarding::Onboarding::new(&home, core_bin.clone()));
            app.manage(coach::Spec::default());
            app.manage(coach::DiskSeen::default());
            app.manage(invites::Pending::default());
            #[cfg(windows)]
            invites::on_args(&handle, &std::env::args().collect::<Vec<_>>());
            app.manage(terminals::Terminals::default());
            app.manage(updates::Updates::new(core_bin.clone()));
            updates::schedule(&handle);
            // If the page never says it is ready (a bug), show it anyway.
            let h = handle.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(3));
                show(&h);
            });
            Ok(())
        })
        .on_page_load(|_, payload| {
            mark(match payload.event() {
                tauri::webview::PageLoadEvent::Started => "page load started",
                tauri::webview::PageLoadEvent::Finished => "page load finished",
            });
        })
        .invoke_handler(browser::only_main(tauri::generate_handler![
            asks::ask_notify,
            asks::ask_badge,
            attachments::overseer_attachment,
            browser::browser_open,
            browser::browser_page,
            browser::browser_bounds,
            browser::browser_show,
            browser::browser_go,
            browser::browser_close,
            browser::browser_leave,
            browser_share::browser_share,
            browser_share::browser_shared,
            browser_share::browser_unshare,
            feed::snapshot,
            feed::call,
            feed::call_here,
            feed::place_use,
            feed::run_log,
            feed::run_unfollow,
            feed::look_now,
            files::file_show,
            hub::hub_list,
            hub::hub_preview,
            hub::hub_install,
            hub::hub_remove,
            invites::invite_take,
            onboarding::onboarding_state,
            onboarding::onboarding_set,
            onboarding::onboarding_progress,
            onboarding::agents_status,
            onboarding::agents_install,
            onboarding::pick_folder,
            onboarding::pick_run_file,
            onboarding::save_run_file,
            onboarding::notify_test,
            coach::permissions_status,
            coach::permission_request,
            coach::settings_open,
            coach::coach_show,
            coach::coach_hide,
            coach::coach_spec,
            coach::coach_frame,
            coach::app_relaunch,
            onboarding::setup_scan,
            outside::open_url,
            panels::panel_files,
            panels::panel_source,
            settings::settings_get,
            settings::settings_set,
            terminals::terminal_attach,
            terminals::terminal_call,
            terminals::terminal_detach,
            updates::update_state,
            updates::update_check,
            updates::update_install,
            ready,
            bench_report,
            launch_options
        ]))
        .build(tauri::generate_context!())
        .expect("build the window")
        .run(|app, event| invites::on_event(app, &event));
}
