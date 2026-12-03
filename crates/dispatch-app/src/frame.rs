//! The window's frame: the five things the app core is (the model, layouts,
//! commands, keys and the mod host), and nothing a mod could do instead.
//!
//! It draws the layout's tree of rows, columns and stacks with a mod in each
//! place, runs commands, turns key presses into commands, and watches the app
//! folder's files so a save applies at once. Everything else on screen is a mod.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::rc::Rc;
use std::time::{Duration, Instant, SystemTime};

use app_core::commands::{AppCommand, Invocation};
use app_core::keys::{Keymap, Resolved, Stroke};
use app_core::layout::{Kind, Layout, Node};
use app_core::settings::{self, Settings};
use app_core::theme::Theme;
use app_core::{AppHome, Origin, shipped};
use gpui::{
    AnyElement, App, ClipboardItem, Context, FocusHandle, Focusable, Hsla, IntoElement,
    KeyDownEvent, ParentElement, Render, SharedString, Styled, Window, div, prelude::*, px, rgba,
};
use model::{Change, CoreState, FeedHandle, FeedMsg, Mirror};
use serde_json::{Map, Value, json};

use crate::api::{Published, Shared};
use crate::mods::Mods;

/// How long the keys of a sequence (`g t`) may be apart.
const SEQUENCE_WAIT: Duration = Duration::from_millis(1200);
/// How long an app toast stays.
const TOAST_FOR: Duration = Duration::from_secs(6);
/// How long a notice from the start (data left at an old default) stays.
const START_NOTICE_FOR: Duration = Duration::from_secs(60);

/// A file the frame reads and watches: when it last changed, and whether it exists.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
struct FileStamp(Option<(SystemTime, u64)>);

impl FileStamp {
    fn of(path: &std::path::Path) -> FileStamp {
        FileStamp(
            std::fs::metadata(path)
                .ok()
                .and_then(|m| Some((m.modified().ok()?, m.len()))),
        )
    }
}

/// A short notice from the app itself (a command that failed, a core error).
#[derive(Debug, Clone)]
struct Toast {
    title: String,
    body: Option<String>,
    level: String,
    at: Instant,
    lasts: Duration,
}

/// Which layout is in force and where it came from.
#[derive(Debug, Clone)]
struct LayoutSource {
    name: String,
    /// `None` for the copy built into the binary, which `layout.reset` uses.
    path: Option<PathBuf>,
    origin: Origin,
    stamp: FileStamp,
}

pub struct Frame {
    pub home: AppHome,
    pub shared: Rc<Shared>,
    pub mods: Mods,
    pub feed: FeedHandle,
    pub mirror: Mirror,
    pub core: CoreState,
    pub settings: Settings,
    settings_value: Value,
    settings_stamps: (FileStamp, FileStamp),
    pub settings_error: Option<String>,
    keymap: Keymap,
    keys_stamps: (FileStamp, FileStamp),
    pub keys_error: Option<String>,
    pub layout: Layout,
    /// The theme in force: the layout's, else the `theme` setting's.
    pub theme: Theme,
    /// What the theme was built from: its spec and the person's theme files.
    theme_inputs: (Value, Vec<(String, FileStamp)>),
    pub theme_error: Option<String>,
    /// Font families the system has, read once, so a font that is not there
    /// falls back to the system's instead of to whatever GPUI finds.
    installed_fonts: std::collections::BTreeSet<String>,
    /// Whether mods should keep still (`motion.reduce`, or the system's).
    reduce_motion: bool,
    /// `$DISPATCH_APP_TITLE`, read once: it wins over `window.title`.
    title_env: Option<String>,
    source: LayoutSource,
    pub layout_error: Option<String>,
    /// Which mod each stack shows, by the stack's first mod.
    visible: BTreeMap<String, String>,
    /// What was shown before, for `panel.back`: (stack, mod).
    history: Vec<(String, String)>,
    pub args: Map<String, Value>,
    pending_keys: Vec<Stroke>,
    pending_at: Instant,
    /// Commands run, newest last, for `status` and tests.
    pub ran: Vec<String>,
    /// The Hub panel's state, which `hub()` hands mods.
    pub hub: Value,
    /// Whether a newer Dispatch is out and how installing it goes, which
    /// `update()` hands mods.
    pub update: Value,
    toasts: Vec<Toast>,
    focus: FocusHandle,
    pub frames: u64,
    pub quit: bool,
    /// A mod `dispatch-app check` is drawing out of sight.
    pub probe: Option<gpui::Entity<gpui_shell::ScriptView>>,
    /// While Customize is shown, the work layout to go back to.
    area_work: Option<String>,
    /// What changed in the app folder while the window is open.
    live: crate::customize::Live,
    /// What `files()` hands mods, read again when the folder changes.
    files: Value,
    /// The last `dispatch-app check` of each mod.
    checks: BTreeMap<String, Value>,
    /// The newest change whose mod's check was let go.
    live_seen: u64,
}

/// The layout Customize is drawn with.
pub const CUSTOMIZE_LAYOUT: &str = "customize";

impl std::fmt::Debug for Frame {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Frame")
            .field("layout", &self.source.name)
            .finish_non_exhaustive()
    }
}

/// `#rrggbb` or `#rrggbbaa` as a colour; magenta when it is neither, so a bad token shows.
pub fn color(hex: &str) -> Hsla {
    let h = hex.trim_start_matches('#');
    let v = u32::from_str_radix(h, 16).unwrap_or(0x00ff_00ff);
    match h.len() {
        8 => rgba(v).into(),
        _ => rgba((v << 8) | 0xff).into(),
    }
}

impl Frame {
    pub fn new(
        home: AppHome,
        shared: Rc<Shared>,
        mods: Mods,
        feed: FeedHandle,
        cx: &mut Context<Self>,
    ) -> Frame {
        let builtin = Layout::parse(builtin_layout()).expect("the shipped default layout parses");
        let mut frame = Frame {
            home,
            shared,
            mods,
            feed,
            mirror: Mirror::default(),
            core: CoreState::Looking,
            settings: Settings::resolve(&shipped_json("settings.json"), &json!({}))
                .expect("shipped settings resolve"),
            settings_value: Value::Null,
            settings_stamps: Default::default(),
            settings_error: None,
            keymap: Keymap::default(),
            keys_stamps: Default::default(),
            keys_error: None,
            layout: builtin,
            theme: Theme::named("dark").expect("the shipped dark theme"),
            theme_inputs: (Value::Null, Vec::new()),
            theme_error: None,
            installed_fonts: cx.text_system().all_font_names().into_iter().collect(),
            reduce_motion: false,
            title_env: std::env::var("DISPATCH_APP_TITLE").ok(),
            source: LayoutSource {
                name: "default".into(),
                path: None,
                origin: Origin::Shipped,
                stamp: FileStamp::default(),
            },
            layout_error: None,
            visible: BTreeMap::new(),
            history: Vec::new(),
            args: Map::new(),
            pending_keys: Vec::new(),
            pending_at: Instant::now(),
            ran: Vec::new(),
            hub: json!({}),
            update: crate::update::initial_state(),
            toasts: Vec::new(),
            focus: cx.focus_handle(),
            frames: 0,
            quit: false,
            probe: None,
            area_work: None,
            live: crate::customize::Live::default(),
            files: Value::Null,
            checks: BTreeMap::new(),
            live_seen: 0,
        };
        frame.read_settings(true);
        frame.read_keys(true);
        frame.read_theme(true);
        frame.sync_looks(cx);
        frame
    }

    // ---- Files -------------------------------------------------------------

    /// Reads `settings.json` over the shipped one. A broken file keeps the last
    /// good settings and writes why beside itself.
    fn read_settings(&mut self, force: bool) -> bool {
        let (mine, theirs) = self.home.layered("settings.json");
        let stamps = (FileStamp::of(&mine), FileStamp::of(&theirs));
        if !force && stamps == self.settings_stamps {
            return false;
        }
        self.settings_stamps = stamps;
        let result = read_json(&theirs)
            .and_then(|s| read_json(&mine).map(|m| (s, m)))
            .and_then(|(s, m)| Settings::resolve(&s, &m).map(|r| (settings::merge(&s, &m), r)));
        match result {
            Ok((value, s)) => {
                self.settings = s;
                self.settings_value = value;
                self.settings_error = None;
            }
            Err(e) => self.settings_error = Some(e),
        }
        note_error(&mine, self.settings_error.as_deref());
        true
    }

    /// Reads `keys.json` over the shipped one, keeping the last good keys on an error.
    fn read_keys(&mut self, force: bool) -> bool {
        let (mine, theirs) = self.home.layered("keys.json");
        let stamps = (FileStamp::of(&mine), FileStamp::of(&theirs));
        if !force && stamps == self.keys_stamps {
            return false;
        }
        self.keys_stamps = stamps;
        let result = read_json(&theirs)
            .and_then(|s| read_json(&mine).map(|m| (s, m)))
            .and_then(|(s, m)| Keymap::resolve(&s, &m))
            .and_then(|k| check_bound_commands(&k).map(|()| k));
        match result {
            Ok(k) => {
                self.keymap = k;
                self.keys_error = None;
            }
            Err(e) => self.keys_error = Some(e),
        }
        note_error(&mine, self.keys_error.as_deref());
        true
    }

    /// Builds the theme from the layout's spec (else the `theme` setting) and
    /// the person's theme files, when either changed. A broken theme file
    /// keeps the last good theme and writes why beside itself.
    fn read_theme(&mut self, force: bool) -> bool {
        let spec = self
            .layout
            .theme
            .clone()
            .unwrap_or_else(|| json!(self.settings.theme));
        let stamps = theme_stamps(&self.home);
        if !force && self.theme_inputs.0 == spec && self.theme_inputs.1 == stamps {
            return false;
        }
        let home = self.home.clone();
        let personal = |name: &str| match home.theme_file(name) {
            Some(path) => read_json(&path),
            None => Err(format!("`{name}` is not a theme name")),
        };
        match Theme::resolve(&spec, &personal) {
            Ok(t) => {
                self.theme = t;
                self.theme_error = None;
            }
            Err(e) => self.theme_error = Some(e),
        }
        let named = spec
            .as_str()
            .or_else(|| spec.get("base").and_then(Value::as_str))
            .unwrap_or("dark");
        if let Some(path) = self.home.theme_file(named) {
            note_error(&path, self.theme_error.as_deref());
        }
        self.theme_inputs = (spec, stamps);
        true
    }

    /// Hands the theme and fonts to gpui-base, whose text boxes draw with
    /// them, and reads whether mods should keep still.
    fn sync_looks(&mut self, cx: &mut App) {
        let (ui, mono) = self.fonts();
        let t = &self.theme;
        let c = |name: &str| color(t.token(name));
        let base = gpui_base::Theme::global_mut(cx);
        base.appearance = if t.appearance == "light" {
            gpui_base::ThemeAppearance::Light
        } else {
            gpui_base::ThemeAppearance::Dark
        };
        let colors = &mut base.tokens.colors;
        colors.background = c("panel");
        colors.foreground = c("text");
        colors.surface = c("panel");
        colors.surface_foreground = c("text");
        colors.primary = c("accent");
        colors.primary_foreground = c("onAccent");
        colors.secondary = c("raised");
        colors.secondary_foreground = c("text");
        colors.muted = c("raised");
        colors.muted_foreground = c("muted");
        colors.accent = c("raisedHover");
        colors.accent_foreground = c("text");
        colors.destructive = c("failure");
        colors.border = c("hairline");
        colors.input = c("control");
        colors.ring = c("focus");
        colors.selection = color(&format!("{}55", &t.token("accent")[..7]));
        base.tokens.typography.sans = ui.into();
        base.tokens.typography.mono = mono.into();
        self.reduce_motion = match &self.settings.motion.reduce {
            Value::Bool(b) => *b,
            _ => cx.reduce_motion(),
        };
    }

    /// The fonts in use: the settings', or the system's when one is not installed.
    pub fn fonts(&self) -> (String, String) {
        let have = |name: &str, fallback: &str| {
            if self.installed_fonts.contains(name) || name.starts_with('.') {
                name.to_owned()
            } else {
                fallback.to_owned()
            }
        };
        (
            have(&self.settings.font.ui, ".SystemUIFont"),
            have(&self.settings.font.mono, "Menlo"),
        )
    }

    /// The window's title, from `$DISPATCH_APP_TITLE` or `window.title`.
    pub fn title(&self) -> String {
        self.settings.title(self.title_env.as_deref())
    }

    /// Applies what settings and theme files say to the window: the theme,
    /// the fonts and the title. Returns whether anything changed.
    fn apply_looks(&mut self, window: &mut Window, cx: &mut App) -> bool {
        let changed = self.read_theme(false);
        self.sync_looks(cx);
        let title = self.title();
        if window.window_title() != title {
            window.set_window_title(&title);
        }
        changed
    }

    /// Uses the layout named `name`: yours, else the shipped one. A broken file
    /// keeps the window as it is and writes why beside the file.
    pub fn use_layout(&mut self, name: &str, window: &mut Window, cx: &mut App) {
        let Some((path, origin)) = self.home.layout_file(name) else {
            self.layout_error = Some(format!(
                "no layout `{name}` in layouts/ or shipped/layouts/"
            ));
            return;
        };
        let stamp = FileStamp::of(&path);
        let parsed = std::fs::read_to_string(&path)
            .map_err(|e| e.to_string())
            .and_then(|t| Layout::parse(&t));
        note_error(&path, parsed.as_ref().err().map(String::as_str));
        self.source = LayoutSource {
            name: name.to_owned(),
            path: Some(path),
            origin,
            stamp,
        };
        match parsed {
            Ok(layout) => {
                self.layout = layout;
                self.layout_error = None;
                self.mount_layout(window, cx);
                self.apply_looks(window, cx);
            }
            Err(e) => self.layout_error = Some(e),
        }
    }

    /// The shipped default layout as built into the binary: what the escape key
    /// returns to, whatever the files on disk say.
    fn reset_layout(&mut self, window: &mut Window, cx: &mut App) {
        self.layout = Layout::parse(builtin_layout()).expect("the shipped default layout parses");
        self.source = LayoutSource {
            name: "default".into(),
            path: None,
            origin: Origin::Shipped,
            stamp: FileStamp::default(),
        };
        self.layout_error = None;
        self.visible.clear();
        self.mount_layout(window, cx);
        self.apply_looks(window, cx);
    }

    fn mount_layout(&mut self, window: &mut Window, cx: &mut App) {
        for name in self.layout.mods() {
            self.mods.ensure(&name, window, cx);
        }
        for extra in self.args.keys().cloned().collect::<Vec<_>>() {
            if self.visible.values().any(|v| *v == extra) {
                self.mods.ensure(&extra, window, cx);
            }
        }
    }

    /// Looks at every watched file; applies what changed. Returns whether
    /// anything on screen may have.
    pub fn poll_files(&mut self, window: &mut Window, cx: &mut App) -> bool {
        let mut changed = self.read_settings(false);
        // In Customize the setting names the work layout, used on the way back.
        if changed
            && self.area_work.is_none()
            && self.settings.layout != self.source.name
            && self.source.path.is_some()
        {
            let name = self.settings.layout.clone();
            self.use_layout(&name, window, cx);
        }
        changed |= self.read_keys(false);
        changed |= self.apply_looks(window, cx);
        if let Some(path) = &self.source.path {
            let now = self.home.layout_file(&self.source.name).map(|(p, _)| p);
            if now.as_ref() != Some(path) || FileStamp::of(path) != self.source.stamp {
                let name = self.source.name.clone();
                self.use_layout(&name, window, cx);
                changed = true;
            }
        }
        changed |= self.mods.poll(window, cx);
        // Customize's view of the folder: what changed, and what is there.
        let found = self.live.scan(&self.home);
        if self.live.latest() > self.live_seen {
            // A check said how a mod's files stood; once they change it no longer holds.
            for name in self.live.mods_changed_since(self.live_seen) {
                self.checks.remove(&name);
            }
            self.live_seen = self.live.latest();
        }
        if found || changed || self.files.is_null() {
            self.read_files();
            changed = true;
        }
        self.toasts.retain(|t| t.at.elapsed() < t.lasts);
        if !self.pending_keys.is_empty() && self.pending_at.elapsed() > SEQUENCE_WAIT {
            self.pending_keys.clear();
        }
        changed
    }

    // ---- The model ---------------------------------------------------------

    /// Applies what the feed said. Returns what changed, for sounds and refreshes.
    pub fn apply_feed(&mut self, msg: FeedMsg) -> Change {
        let mut change = Change::default();
        match msg {
            FeedMsg::State(s) => {
                if s != self.core {
                    self.core = s;
                    change.lists.insert("core");
                }
            }
            FeedMsg::Snapshot(s) => {
                // The Overseer and run logs are not in the snapshot; they are read beside it.
                let overseer = std::mem::take(&mut self.mirror.overseer);
                let run_logs = std::mem::take(&mut self.mirror.run_logs);
                self.mirror = Mirror::from_snapshot(&s);
                self.mirror.overseer = overseer;
                self.mirror.run_logs = run_logs;
                change.lists.extend(model::mirror::LISTS.iter().copied());
            }
            FeedMsg::Overseer(read) => {
                self.mirror.overseer.replace(&read);
                change.lists.insert(model::mirror::OVERSEER);
            }
            FeedMsg::RunLog { run, log } => {
                self.mirror.run_logs.replace(&run, &log);
                change.lists.insert(model::run_logs::RUN_LOGS);
            }
            FeedMsg::RunEntry(params) => {
                if self.mirror.run_logs.push(&params) {
                    change.lists.insert(model::run_logs::RUN_LOGS);
                }
            }
            FeedMsg::Event { seq, kind, params } => match self.mirror.apply(seq, &kind, &params) {
                Ok(c) => change.merge(c),
                Err(_) => self.feed.resubscribe(),
            },
        }
        for item in &change.newly_flagged {
            let words = needs_words(item, &self.mirror);
            self.toast("Needs you", Some(words), "warning");
        }
        change
    }

    /// Copies what mods read into the module's shared state.
    pub fn publish(&self) {
        let mut core = serde_json::to_value(&self.core).unwrap_or(Value::Null);
        core["seq"] = json!(self.mirror.seq);
        // Mail moved: mods that read the inbox read it again when this changes.
        core["mail"] = json!(self.mirror.mail);
        let mut theme = self.theme.to_json();
        let (ui, mono) = self.fonts();
        theme["fonts"] = json!({"ui": ui, "mono": mono});
        theme["reduceMotion"] = json!(self.reduce_motion);
        // Mods read the fonts in use, which are the settings' unless one is missing.
        let mut settings = self.settings_value.clone();
        if settings.get("font").is_some_and(Value::is_object) {
            settings["font"]["ui"] = json!(ui);
            settings["font"]["mono"] = json!(mono);
        }
        let mut shown: Vec<String> = self
            .layout
            .mods()
            .into_iter()
            .filter(|m| self.is_visible(m))
            .collect();
        for v in self.visible.values() {
            if !shown.contains(v) {
                shown.push(v.clone());
            }
        }
        let app = json!({
            "home": self.home.root.display().to_string(),
            "layout": self.source.name,
            "area": if self.area_work.is_some() { "customize" } else { "work" },
            "workLayout": self.area_work.as_ref().map_or(&self.source.name, |_| &self.settings.layout),
            "shown": shown,
            "person": std::env::var("DISPATCH_APP_PERSON")
                .or_else(|_| std::env::var("USER"))
                .unwrap_or_default(),
        });
        *self.shared.published.borrow_mut() = Published {
            app,
            lists: self.mirror.lists.clone(),
            recent: self.mirror.recent.iter().cloned().collect(),
            overseer: self.mirror.overseer.to_json(),
            run_logs: self.mirror.run_logs.to_json(),
            hub: self.hub.clone(),
            files: self.files.clone(),
            changes: self.changes_json(),
            update: self.update.clone(),
            core,
            args: self.args.clone(),
            theme,
            settings,
            zoom: f64::from(self.settings.zoom),
        };
    }

    // ---- Commands ----------------------------------------------------------

    /// Runs the commands mods queued.
    pub fn drain(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let queued: Vec<_> = self.shared.queue.borrow_mut().drain(..).collect();
        for q in queued {
            self.execute(q.invocation, window, cx);
        }
    }

    /// Runs one command. Core methods go to the core off the main thread;
    /// their errors come back as toasts.
    pub fn execute(&mut self, invocation: Invocation, window: &mut Window, cx: &mut Context<Self>) {
        match invocation {
            Invocation::Core { method, params } => {
                self.ran.push(method.clone());
                let Some(client) = self.feed.client() else {
                    self.toast(
                        "No core is connected",
                        Some(format!("`{method}` was not run.")),
                        "error",
                    );
                    cx.notify();
                    return;
                };
                // Not every answer sends an event; the Overseer is read again after any.
                let feed = method.starts_with("overseer.").then(|| self.feed.clone());
                cx.spawn(async move |this, cx| {
                    let result = cx
                        .background_executor()
                        .spawn(async move {
                            client
                                .call(&method, &params)
                                .map_err(|e| (method, e.to_string()))
                        })
                        .await;
                    if let Some(feed) = feed {
                        feed.reread_overseer();
                    }
                    if let Err((method, e)) = result {
                        this.update(cx, |f, cx| {
                            f.toast(&format!("`{method}` failed"), Some(e), "error");
                            cx.notify();
                        })
                        .ok();
                    }
                })
                .detach();
            }
            Invocation::App(c) => {
                self.ran.push(command_name(&c).to_owned());
                self.app_command(c, window, cx);
            }
        }
    }

    fn app_command(&mut self, c: AppCommand, window: &mut Window, cx: &mut Context<Self>) {
        match c {
            AppCommand::AddProject => self.add_project(cx),
            c @ (AppCommand::Area { .. }
            | AppCommand::Revert { .. }
            | AppCommand::Undo { .. }
            | AppCommand::LayoutReset
            | AppCommand::LayoutUse { .. }) => {
                self.area_command(c, window, cx);
            }
            AppCommand::Customize { prompt, agent } => self.customize(&prompt, agent, cx),
            AppCommand::Quit => {
                self.quit = true;
                cx.quit();
            }
            c @ (AppCommand::HubInstall { .. }
            | AppCommand::HubPreview { .. }
            | AppCommand::HubRefresh
            | AppCommand::HubRemove { .. }) => self.hub_command(c, cx),
            c @ (AppCommand::UpdateCheck | AppCommand::UpdateInstall) => self.updates(&c, cx),
            AppCommand::BrowserOpen { url } => {
                // Tests read the address from a file instead of a browser opening.
                if let Some(log) = std::env::var_os("DISPATCH_APP_BROWSER_LOG") {
                    let line = format!("{url}\n");
                    let mut f = std::fs::OpenOptions::new()
                        .create(true)
                        .append(true)
                        .open(log);
                    if let Ok(f) = f.as_mut() {
                        let _ = std::io::Write::write_all(f, line.as_bytes());
                    }
                } else {
                    cx.open_url(&url);
                }
            }
            AppCommand::ClipboardCopy { text } => {
                cx.write_to_clipboard(ClipboardItem::new_string(text));
            }
            AppCommand::CoreRetry => self.feed.look_now(),
            AppCommand::ModReload { name } => self.mods.reload(&name, window, cx),
            AppCommand::PanelBack => {
                if let Some((stack, name)) = self.history.pop() {
                    self.visible.insert(stack, name);
                }
            }
            AppCommand::PanelShow { name, args } => self.show(&name, args, window, cx),
            AppCommand::RunOpen { run } => self.open_run(&run, window, cx),
            AppCommand::SessionOpen { id } if self.run_of_session(&id).is_some() => {
                let run = self.run_of_session(&id).unwrap_or_default();
                self.open_run(&run, window, cx);
            }
            AppCommand::SessionOpen { id } => match self.mirror.open_target(&id) {
                model::Open::Terminal(t) => {
                    self.show(
                        "terminal",
                        json!({"terminal": t, "session": id}),
                        window,
                        cx,
                    );
                    self.focus_terminal(t, window);
                }
                model::Open::Teammate { machine } => self.toast(
                    "A teammate's session",
                    Some(format!(
                        "{id} runs on {}; only its own core can open it.",
                        machine.as_deref().unwrap_or("their machine")
                    )),
                    "info",
                ),
                model::Open::NoTerminal | model::Open::Unknown => self.toast(
                    "This session has no terminal",
                    Some(format!("{id} joined through the MCP.")),
                    "info",
                ),
            },
            AppCommand::SettingsSet { path, value } => self.write_setting(&path, value),
            AppCommand::TaskOpen { project, id } => {
                self.show("task", json!({"project": project, "id": id}), window, cx);
            }
            AppCommand::TerminalOpen { terminal, name } => {
                let name = name.unwrap_or_else(|| "terminal".into());
                self.show(&name, json!({"terminal": terminal}), window, cx);
                self.focus_terminal(terminal, window);
            }
            AppCommand::Toast { title, body, level } => {
                self.toast(&title, body, level.as_deref().unwrap_or("info"));
            }
            AppCommand::ZoomIn => {
                self.write_setting("zoom", json!(round2(self.settings.zoom * 1.1)));
            }
            AppCommand::ZoomOut => {
                self.write_setting("zoom", json!(round2(self.settings.zoom / 1.1)));
            }
            AppCommand::ZoomReset => self.write_setting("zoom", Value::Null),
        }
        // Settings changes land through the file, as anyone's edit would.
        self.read_settings(false);
        self.apply_looks(window, cx);
        self.publish();
        self.mods.refresh_all(cx);
        cx.notify();
    }

    /// Starts the person's coding agent (`claude` or `codex`, or the program
    /// `DISPATCH_APP_AGENT_BIN` names) in a core-held terminal whose folder is
    /// the app folder, with `prompt` as its first words, and shows that
    /// terminal. The agent reads `AGENTS.md` there and edits the mods and
    /// themes in place; the window reloads what it saves.
    fn customize(&mut self, prompt: &str, agent: Option<String>, cx: &mut Context<Self>) {
        let Some(client) = self.feed.client() else {
            self.toast(
                "No core is connected",
                Some("The agent runs in a terminal the core holds.".into()),
                "error",
            );
            return;
        };
        let agent = agent.unwrap_or_else(|| "claude".into());
        let program = std::env::var("DISPATCH_APP_AGENT_BIN").unwrap_or_else(|_| agent.clone());
        let params = json!({
            "argv": [program, prompt],
            "cwd": self.home.root.display().to_string(),
            "name": format!("{agent}-changes-the-app"),
        });
        cx.spawn(async move |this, cx| {
            let result = cx
                .background_executor()
                .spawn(async move { client.call("terminal.run", &params) })
                .await;
            this.update(cx, |f, cx| {
                match result {
                    Ok(t) => {
                        let id = t["id"].as_str().unwrap_or_default().to_owned();
                        // The agent's conversation is the middle of Customize.
                        let mut queue = f.shared.queue.borrow_mut();
                        queue.push(crate::api::Queued {
                            invocation: Invocation::App(AppCommand::Area {
                                area: Some("customize".into()),
                            }),
                        });
                        queue.push(crate::api::Queued {
                            invocation: Invocation::App(AppCommand::TerminalOpen {
                                terminal: id,
                                name: Some("customize".into()),
                            }),
                        });
                        drop(queue);
                        if let Some(drain) = f.shared.drain.borrow().clone() {
                            cx.defer(move |cx| drain(cx));
                        }
                    }
                    Err(e) => f.toast(
                        &format!("{agent} did not start"),
                        Some(e.to_string()),
                        "error",
                    ),
                }
                cx.notify();
            })
            .ok();
        })
        .detach();
    }

    /// Customize's commands (going in and out, undo, back to shipped) and
    /// the layout's, which in Customize change only the way back.
    fn area_command(&mut self, c: AppCommand, window: &mut Window, cx: &mut App) {
        match c {
            AppCommand::Area { area } => {
                let into = area.map_or(self.area_work.is_none(), |a| a == "customize");
                if into {
                    self.enter_customize(window, cx);
                } else {
                    self.leave_customize(window, cx);
                }
            }
            AppCommand::Revert { kind, name } => {
                let kind =
                    crate::customize::Kind::parse(&kind).unwrap_or(crate::customize::Kind::Mod);
                let done = self.live.revert(&self.home, kind, &name);
                self.after_customize_write(done, window, cx);
            }
            AppCommand::Undo { change } => {
                let done = self.live.undo(&self.home, change);
                self.after_customize_write(done, window, cx);
            }
            AppCommand::LayoutReset => {
                self.area_work = None;
                self.reset_layout(window, cx);
                self.write_setting("layout", Value::Null);
            }
            AppCommand::LayoutUse { name } if name == CUSTOMIZE_LAYOUT => {
                self.enter_customize(window, cx);
            }
            // In Customize a layout picked is the one work goes back to.
            AppCommand::LayoutUse { name } if self.area_work.is_some() => {
                if self.home.layout_file(&name).is_some() {
                    self.write_setting("layout", json!(name));
                } else {
                    self.toast("No such layout", Some(format!("`{name}`")), "error");
                }
            }
            AppCommand::LayoutUse { name } => {
                self.use_layout(&name, window, cx);
                if self.layout_error.is_none() {
                    self.write_setting("layout", json!(name));
                }
            }
            _ => {}
        }
    }

    /// Goes into Customize: its layout, without changing the `layout`
    /// setting, which stays the work layout to go back to.
    fn enter_customize(&mut self, window: &mut Window, cx: &mut App) {
        if self.area_work.is_some() {
            return;
        }
        let work = self.source.name.clone();
        self.use_layout(CUSTOMIZE_LAYOUT, window, cx);
        if self.source.name == CUSTOMIZE_LAYOUT && self.layout_error.is_none() {
            self.area_work = Some(work);
            self.read_files();
        } else {
            let why = self.layout_error.take();
            self.use_layout(&work, window, cx);
            self.toast("Customize did not open", why, "error");
        }
    }

    /// Back to work: the layout the `layout` setting names, which a layout
    /// picked in Customize changed.
    fn leave_customize(&mut self, window: &mut Window, cx: &mut App) {
        if self.area_work.take().is_some() {
            let name = self.settings.layout.clone();
            self.use_layout(&name, window, cx);
            if self.layout_error.is_some() {
                self.reset_layout(window, cx);
            }
        }
    }

    /// After an undo or a revert: a toast saying what happened, and the
    /// window following the files at once.
    fn after_customize_write(
        &mut self,
        done: Result<String, String>,
        window: &mut Window,
        cx: &mut App,
    ) {
        match done {
            Ok(words) => self.toast(&words, None, "success"),
            Err(e) => self.toast("Nothing was changed", Some(e), "error"),
        }
        self.poll_files(window, cx);
        self.read_files();
    }

    /// How each mod stands in the window now, for `files()` and `changes()`.
    fn mod_state(&self, name: &str) -> Option<crate::customize::ModState> {
        self.mods
            .mounted
            .get(name)
            .map(|m| crate::customize::ModState {
                loaded: m.view.is_some(),
                loads: m.loads,
                error: m.load_error.clone().or_else(|| m.render_error.clone()),
            })
    }

    /// Reads the app folder again for `files()`.
    fn read_files(&mut self) {
        self.files = crate::customize::files(
            &self.home,
            &|name| self.mod_state(name),
            &self.checks,
            &self.keymap.list(),
            (self.keys_error.as_deref(), self.settings_error.as_deref()),
        );
    }

    /// Notes what `dispatch-app check` said of a mod, for Customize.
    pub fn note_check(&mut self, name: &str, result: Value) {
        self.checks.insert(name.to_owned(), result);
        self.read_files();
    }

    /// The change log as `changes()` hands it: each change with whether
    /// what it touched loads now.
    fn changes_json(&self) -> Value {
        use crate::customize::Kind;
        let error_of = |path: Option<std::path::PathBuf>| {
            path.and_then(|p| std::fs::read_to_string(AppHome::error_file(&p)).ok())
        };
        self.live.to_json(&|kind, name| {
            let (state, error) = match kind {
                Kind::Mod => match self.mod_state(name) {
                    Some(m) if m.error.is_some() => ("failed", m.error),
                    Some(m) if m.loaded => ("loaded", None),
                    _ => match self.home.mod_dir(name) {
                        None => ("gone", None),
                        Some((dir, _)) => {
                            // Not on screen: the `.error` beside it, else
                            // what a check of it said.
                            let check = self
                                .checks
                                .get(name)
                                .filter(|c| c["loaded"] == false || c["drew"] == false);
                            match (error_of(Some(dir)), check) {
                                (Some(e), _) => ("failed", Some(e)),
                                (None, Some(c)) => (
                                    "failed",
                                    Some(
                                        c["error"]
                                            .as_str()
                                            .unwrap_or("It did not draw.")
                                            .to_owned(),
                                    ),
                                ),
                                (None, None) => ("saved", None),
                            }
                        }
                    },
                },
                Kind::Layout => {
                    let file = self.home.layout_file(name).map(|(p, _)| p);
                    let in_use = name == self.source.name
                        || self.area_work.is_some() && name == self.settings.layout;
                    match (file.is_some(), error_of(file)) {
                        (false, _) => ("gone", None),
                        (_, Some(e)) => ("failed", Some(e)),
                        _ if in_use => ("loaded", None),
                        _ => ("saved", None),
                    }
                }
                Kind::Theme => {
                    let in_use = name == self.theme.name;
                    let error = self.files["themes"]
                        .as_array()
                        .and_then(|ts| ts.iter().find(|t| t["name"] == name))
                        .and_then(|t| t["error"].as_str().map(str::to_owned));
                    match error {
                        Some(e) => ("failed", Some(e)),
                        None if in_use => ("loaded", None),
                        None => ("saved", None),
                    }
                }
                Kind::Keys => match &self.keys_error {
                    Some(e) => ("failed", Some(e.clone())),
                    None => ("loaded", None),
                },
                Kind::Settings => match &self.settings_error {
                    Some(e) => ("failed", Some(e.clone())),
                    None => ("loaded", None),
                },
            };
            json!({"state": state, "error": error})
        })
    }

    /// The hub's commands, each a job off the main thread.
    fn hub_command(&mut self, c: AppCommand, cx: &mut Context<Self>) {
        use crate::hub::Job;
        let job = match c {
            AppCommand::HubInstall { id, commit } => Job::Install(id, commit),
            AppCommand::HubPreview { id } => Job::Preview(id),
            AppCommand::HubRemove { id } => Job::Remove(id),
            _ => Job::Refresh,
        };
        self.hub_job(job, cx);
    }

    /// Runs a hub job off the main thread; the Hub panel reads the result,
    /// and any refusal, through `hub()`.
    fn hub_job(&mut self, job: crate::hub::Job, cx: &mut Context<Self>) {
        self.hub["busy"] = json!(job.words());
        self.hub["error"] = Value::Null;
        self.hub["done"] = Value::Null;
        let home = app_core::AppHome::new(self.home.root.clone());
        cx.spawn(async move |this, cx| {
            let result = cx
                .background_executor()
                .spawn(async move { job.run(&home) })
                .await;
            this.update(cx, |f, cx| {
                f.hub["busy"] = Value::Null;
                match result {
                    Ok(Value::Object(changes)) => {
                        for (k, v) in changes {
                            f.hub[k] = v;
                        }
                    }
                    Ok(_) => {}
                    Err(e) => f.hub["error"] = json!(e),
                }
                f.publish();
                f.mods.refresh_all(cx);
                cx.notify();
            })
            .ok();
        })
        .detach();
    }

    /// `update.check` (said either way, since a person asked) or `update.install`.
    fn updates(&mut self, c: &AppCommand, cx: &mut Context<Self>) {
        if matches!(c, AppCommand::UpdateInstall) {
            self.install_update(cx);
        } else {
            self.check_update(true, cx);
        }
    }

    /// Looks for a newer Dispatch off the main thread. A newer one found for
    /// the first time is also said in a toast; `asked` says so when there is
    /// none, too.
    pub fn check_update(&mut self, asked: bool, cx: &mut Context<Self>) {
        if !self.update["busy"].is_null() {
            return;
        }
        if !crate::update::enabled() {
            self.update["error"] = json!(crate::update::NOT_A_BUNDLE);
            return;
        }
        self.update["busy"] = json!("Looking for a newer Dispatch");
        self.update["error"] = Value::Null;
        cx.spawn(async move |this, cx| {
            let result = cx
                .background_executor()
                .spawn(async { crate::update::check() })
                .await;
            this.update(cx, |f, cx| {
                f.update["busy"] = Value::Null;
                f.update["checkedAtMs"] = json!(now_ms());
                match result {
                    Ok(found) => {
                        let before = f.update["latest"]["version"].clone();
                        let latest = serde_json::to_value(&found).unwrap_or(Value::Null);
                        f.update["latest"] = latest;
                        match found {
                            Some(r) if before != json!(r.version) => f.toast(
                                &format!("Dispatch {} is ready", r.version),
                                Some(format!(
                                    "Install it from the sidebar. {}",
                                    crate::update::AGENTS_KEEP_RUNNING
                                )),
                                "info",
                            ),
                            None if asked => f.toast(
                                &format!("Dispatch {} is the newest", crate::update::CURRENT),
                                None,
                                "info",
                            ),
                            _ => {}
                        }
                    }
                    Err(e) => f.update["error"] = json!(e),
                }
                f.publish();
                f.mods.refresh_all(cx);
                cx.notify();
            })
            .ok();
        })
        .detach();
    }

    /// Installs the newer Dispatch found by `check_update`, off the main
    /// thread, then starts it and closes this window. The core restarts on
    /// the new version while it works; agents keep running in their holders.
    fn install_update(&mut self, cx: &mut Context<Self>) {
        if !self.update["busy"].is_null() {
            return;
        }
        let release: Option<crate::update::Release> =
            serde_json::from_value(self.update["latest"].clone()).ok();
        let Some(release) = release else {
            self.update["error"] =
                json!("No newer Dispatch is known; `update.check` looks for one.");
            return;
        };
        let Some(bundle) = crate::update::this_bundle() else {
            self.update["error"] = json!(crate::update::NOT_A_BUNDLE);
            return;
        };
        let setting = self.settings.core.bin.clone().map(PathBuf::from);
        let core_bin =
            model::find::installed(&model::find::candidates_from_env(setting.as_deref()));
        let paths = core_client::CorePaths::from_env();
        self.update["error"] = Value::Null;
        self.update["busy"] = json!(crate::update::Step::Downloading.words(&release.version));
        let (steps_tx, mut steps_rx) = futures::channel::mpsc::unbounded::<String>();
        cx.spawn(async move |this, cx| {
            use futures::StreamExt as _;
            while let Some(words) = steps_rx.next().await {
                let alive = this.update(cx, |f, cx| {
                    f.update["busy"] = json!(words);
                    f.publish();
                    f.mods.refresh_all(cx);
                    cx.notify();
                });
                if alive.is_err() {
                    return;
                }
            }
        })
        .detach();
        cx.spawn(async move |this, cx| {
            let version = release.version.clone();
            let result = cx
                .background_executor()
                .spawn(async move {
                    let step = |s: crate::update::Step| {
                        steps_tx.unbounded_send(s.words(&release.version)).ok();
                    };
                    crate::update::install(&release, &bundle, core_bin.as_deref(), &paths, &step)
                })
                .await;
            this.update(cx, |f, cx| {
                let reopened = result.and_then(|done| {
                    if let Some(note) = &done.core_note {
                        eprintln!("dispatch-app: updated to {version}; {note}");
                    }
                    crate::update::reopen_after(std::process::id(), &done.program)
                });
                match reopened {
                    Ok(()) => {
                        f.update["busy"] = json!(format!("Reopening Dispatch {version}"));
                        f.quit = true;
                        cx.quit();
                    }
                    Err(e) => {
                        f.update["busy"] = Value::Null;
                        f.update["error"] = json!(e);
                        f.toast("Dispatch did not update", Some(e), "error");
                    }
                }
                f.publish();
                f.mods.refresh_all(cx);
                cx.notify();
            })
            .ok();
        })
        .detach();
    }

    /// Asks for a folder and adds it to the core as a project, then shows its
    /// board. `DISPATCH_APP_PICK_FOLDER` stands in for the chooser in tests.
    fn add_project(&mut self, cx: &mut Context<Self>) {
        let Some(client) = self.feed.client() else {
            self.toast(
                "No core is connected",
                Some("Projects live in the core.".into()),
                "error",
            );
            return;
        };
        let chosen = std::env::var_os("DISPATCH_APP_PICK_FOLDER").map(PathBuf::from);
        let asked = chosen.is_none().then(|| {
            cx.prompt_for_paths(gpui::PathPromptOptions {
                files: false,
                directories: true,
                multiple: false,
                prompt: Some("Add project".into()),
            })
        });
        cx.spawn(async move |this, cx| {
            let folder = match asked {
                None => chosen,
                Some(rx) => rx
                    .await
                    .ok()
                    .and_then(Result::ok)
                    .flatten()
                    .and_then(|paths| paths.into_iter().next()),
            };
            let Some(folder) = folder else { return };
            let params = json!({ "path": folder.display().to_string() });
            let result = cx
                .background_executor()
                .spawn(async move { client.call("project.add", &params) })
                .await;
            this.update(cx, |f, cx| {
                match result {
                    Ok(p) => {
                        let name = p["name"].as_str().unwrap_or_default().to_owned();
                        let id = p["id"].as_str().unwrap_or_default().to_owned();
                        f.toast(&format!("Added {name}"), None, "success");
                        f.shared.queue.borrow_mut().push(crate::api::Queued {
                            invocation: Invocation::App(AppCommand::PanelShow {
                                name: "board".into(),
                                args: json!({ "project": id }),
                            }),
                        });
                        if let Some(drain) = f.shared.drain.borrow().clone() {
                            cx.defer(move |cx| drain(cx));
                        }
                    }
                    Err(e) => f.toast("Project not added", Some(e.to_string()), "error"),
                }
                cx.notify();
            })
            .ok();
        })
        .detach();
    }

    /// Shows `name` with `args` where the layout keeps it. A mod the layout
    /// does not place is shown in the first stack, until something else is.
    fn show(&mut self, name: &str, args: Value, window: &mut Window, cx: &mut App) {
        if !app_core::layout::valid_name(name) {
            self.toast(
                "No such panel",
                Some(format!("`{name}` is not a mod name.")),
                "error",
            );
            return;
        }
        // Customize's mods (the hub among them) are shown in Customize, and
        // a work view shown from Customize goes back to work for it.
        let placed = self.layout.mods().iter().any(|m| m == name);
        if !placed {
            let in_area = self
                .home
                .layout_file(CUSTOMIZE_LAYOUT)
                .and_then(|(p, _)| std::fs::read_to_string(p).ok())
                .and_then(|t| Layout::parse(&t).ok())
                .is_some_and(|l| l.mods().iter().any(|m| m == name));
            if in_area {
                self.enter_customize(window, cx);
            } else if self.area_work.is_some() {
                self.leave_customize(window, cx);
            }
        }
        self.args.insert(name.to_owned(), args);
        let stack = self
            .layout
            .stack_of(name)
            .or_else(|| first_stack(&self.layout.root));
        if let Some(stack) = stack {
            let key = stack[0].clone();
            let was = self
                .visible
                .get(&key)
                .cloned()
                .unwrap_or_else(|| key.clone());
            if was != name {
                self.history.push((key.clone(), was));
            }
            self.visible.insert(key, name.to_owned());
        }
        self.mods.ensure(name, window, cx);
    }

    /// The run holding session `id`, when the layout has the run view to show
    /// it in; a layout without one (`classic`) opens sessions as terminals.
    fn run_of_session(&self, id: &str) -> Option<String> {
        if !self.layout.mods().iter().any(|m| m == "run") {
            return None;
        }
        self.mirror
            .list("runs")
            .iter()
            .filter(|r| r["session"] == id)
            .max_by_key(|r| r["createdAtMs"].as_i64().unwrap_or(0))
            .and_then(|r| r["id"].as_str().map(str::to_owned))
    }

    /// Shows a run's view, with its terminal for "Show the raw terminal".
    fn open_run(&mut self, run: &str, window: &mut Window, cx: &mut App) {
        let r = self.mirror.list("runs").iter().find(|r| r["id"] == run);
        let session = r.and_then(|r| r["session"].as_str()).map(str::to_owned);
        let terminal = session
            .as_deref()
            .and_then(|s| match self.mirror.open_target(s) {
                model::Open::Terminal(t) => Some(t),
                _ => None,
            });
        self.show(
            "run",
            json!({"run": run, "session": session, "terminal": terminal}),
            window,
            cx,
        );
    }

    /// Gives the keyboard to the terminal view showing `terminal`, once the
    /// mod has drawn it.
    fn focus_terminal(&self, terminal: String, window: &mut Window) {
        focus_terminal_soon(self.shared.clone(), terminal, window, 10);
    }

    /// Writes one setting into the person's settings.json, `null` removing it.
    fn write_setting(&mut self, path: &str, value: Value) {
        let (mine, _) = self.home.layered("settings.json");
        let mut personal = read_json(&mine).unwrap_or_else(|_| json!({}));
        let result = if value.is_null() {
            remove_path(&mut personal, path);
            Ok(())
        } else {
            settings::set_path(&mut personal, path, value)
        };
        match result.and_then(|()| {
            let text = serde_json::to_string_pretty(&personal).map_err(|e| e.to_string())?;
            std::fs::write(&mine, text + "\n").map_err(|e| e.to_string())
        }) {
            Ok(()) => {}
            Err(e) => self.toast("Settings not saved", Some(e), "error"),
        }
    }

    fn toast(&mut self, title: &str, body: Option<String>, level: &str) {
        self.push_toast(title, body, level, TOAST_FOR);
    }

    /// A notice found as the app started, such as data left at an old
    /// default folder: it stays long enough to be read after launch.
    pub fn notice_at_start(&mut self, body: String) {
        self.push_toast(
            "Earlier data not loaded",
            Some(body),
            "warning",
            START_NOTICE_FOR,
        );
    }

    fn push_toast(&mut self, title: &str, body: Option<String>, level: &str, lasts: Duration) {
        self.toasts.push(Toast {
            title: title.to_owned(),
            body,
            level: level.to_owned(),
            at: Instant::now(),
            lasts,
        });
        if self.toasts.len() > 4 {
            self.toasts.remove(0);
        }
    }

    // ---- Keys --------------------------------------------------------------

    /// A key press, from either phase. Returns whether it ran or began something.
    pub fn key(&mut self, stroke: Stroke, window: &mut Window, cx: &mut Context<Self>) -> bool {
        if self.pending_at.elapsed() > SEQUENCE_WAIT {
            self.pending_keys.clear();
        }
        self.pending_keys.push(stroke);
        self.pending_at = Instant::now();
        match self.keymap.lookup(&self.pending_keys) {
            Resolved::Run(binding) => {
                self.pending_keys.clear();
                match app_core::commands::parse(&binding.command, &binding.args) {
                    Ok(inv) => self.execute(inv, window, cx),
                    Err(e) => self.toast("A key's command did not run", Some(e), "error"),
                }
                cx.notify();
                true
            }
            Resolved::Pending => true,
            Resolved::None => {
                self.pending_keys.clear();
                false
            }
        }
    }

    // ---- What `status` reports -----------------------------------------------

    pub fn status(&self, window: &Window, cx: &App) -> Value {
        let panels: Vec<Value> = self
            .layout
            .mods()
            .iter()
            .map(|name| {
                let m = self.mods.mounted.get(name);
                json!({
                    "mod": name,
                    "visible": self.is_visible(name),
                    "mounted": m.is_some_and(|m| m.view.is_some()),
                    "origin": m.map(|m| m.origin),
                    "dir": m.map(|m| m.dir.display().to_string()),
                    "loads": m.map_or(0, |m| m.loads),
                    "loadError": m.and_then(|m| m.load_error.clone()),
                    "renderError": m.and_then(|m| m.render_error.clone()),
                })
            })
            .collect();
        let counts: Map<String, Value> = model::mirror::LISTS
            .iter()
            .map(|l| ((*l).to_owned(), json!(self.mirror.list(l).len())))
            .collect();
        let focused = self.focus.contains_focused(window, cx);
        json!({
            "pid": std::process::id(),
            "home": self.home.root.display().to_string(),
            "layout": {
                "name": self.source.name,
                "origin": self.source.origin,
                "path": self.source.path.as_ref().map(|p| p.display().to_string()),
                "error": self.layout_error,
                "theme": self.theme.name,
                "tree": tree_json(&self.layout.root, self),
            },
            "panels": panels,
            "args": self.args,
            "core": self.core,
            "seq": self.mirror.seq,
            "counts": counts,
            "settings": self.settings_value,
            "settingsError": self.settings_error,
            "themeError": self.theme_error,
            "title": window.window_title(),
            "fonts": {"ui": self.fonts().0, "mono": self.fonts().1},
            "keysError": self.keys_error,
            "ran": self.ran.iter().rev().take(40).collect::<Vec<_>>(),
            "toasts": self.toasts.iter().map(|t| json!({"title": t.title, "body": t.body, "level": t.level})).collect::<Vec<_>>(),
            "frames": self.frames,
            "terminals": self.shared.terminals.borrow().iter().map(|(id, v)| {
                let v = v.read(cx);
                let mut st = v.status();
                st["element"] = json!(id);
                st["screen"] = json!(v.screen_text());
                st["focused"] = json!(gpui::Focusable::focus_handle(v, cx).is_focused(window));
                st
            }).collect::<Vec<_>>(),
            "focused": focused,
            "update": self.update,
        })
    }

    fn is_visible(&self, name: &str) -> bool {
        if let Some(stack) = self.layout.stack_of(name) {
            return self
                .visible
                .get(&stack[0])
                .map_or(stack[0] == name, |v| v == name);
        }
        // A plain node with a `with` is drawn only while that mod is shown.
        let placed = self.layout.mods().iter().any(|m| m == name)
            && self
                .layout
                .with_of(name)
                .is_none_or(|w| w != name && self.is_visible(&w));
        placed || self.visible.values().any(|v| v == name)
    }

    // ---- Drawing -----------------------------------------------------------

    fn token(&self, name: &str) -> Hsla {
        color(self.theme.token(name))
    }

    fn render_node(&self, node: &Node, last: bool, row: bool) -> AnyElement {
        self.render_node_in(node, last, row, false)
    }

    /// One node; `in_card` leaves out the divider a card's children would
    /// otherwise draw between them.
    fn render_node_in(&self, node: &Node, last: bool, row: bool, in_card: bool) -> AnyElement {
        let mut el = div().flex().overflow_hidden().min_w_0().min_h_0();
        if let Some(w) = node.size.width {
            el = el.w(px(self.settings.px(w))).flex_none();
        }
        if let Some(h) = node.size.height {
            el = el.h(px(self.settings.px(h))).flex_none();
        }
        if node.size.width.is_none() && node.size.height.is_none() {
            el.style().flex_grow = Some(node.size.grow);
            el.style().flex_shrink = Some(1.0);
            el.style().flex_basis = Some(px(0.).into());
        }
        if node.card {
            let z = |p: f32| px(self.settings.px(p));
            let radius = self
                .theme
                .radius
                .get("panel")
                .and_then(|v| serde_json::from_value::<f32>(v.clone()).ok())
                .unwrap_or(10.0);
            el = el
                .mx(z(8.))
                .mb(z(8.))
                .rounded(z(radius))
                .border_1()
                .border_color(self.token("hairline"))
                .bg(self.token("panel"));
        } else if !last && !in_card {
            el = if row {
                el.border_r_1()
            } else {
                el.border_b_1()
            }
            .border_color(self.token("hairline"));
        }
        let quiet = node.card || node.plain;
        match &node.kind {
            Kind::Row(children) => {
                let shown = self.drawn(children);
                el.flex_row().children(
                    shown
                        .iter()
                        .enumerate()
                        .map(|(i, c)| self.render_node_in(c, i + 1 == shown.len(), true, quiet)),
                )
            }
            Kind::Column(children) => {
                let shown = self.drawn(children);
                el.flex_col().children(
                    shown
                        .iter()
                        .enumerate()
                        .map(|(i, c)| self.render_node_in(c, i + 1 == shown.len(), false, quiet)),
                )
            }
            Kind::Mod(name) => el.child(self.panel(name)),
            Kind::Stack(names) => {
                let shown = self
                    .visible
                    .get(&names[0])
                    .cloned()
                    .unwrap_or_else(|| names[0].clone());
                el.child(self.panel(&shown))
            }
        }
        .into_any_element()
    }

    /// The children drawn now: those without a `with`, or whose `with` mod is shown.
    fn drawn<'a>(&self, children: &'a [Node]) -> Vec<&'a Node> {
        children
            .iter()
            .filter(|c| c.with.as_deref().is_none_or(|w| self.is_visible(w)))
            .collect()
    }

    /// One mod's place: the mod, under a banner while its newest files do
    /// not load; or why it cannot be shown at all.
    fn panel(&self, name: &str) -> AnyElement {
        let m = self.mods.mounted.get(name);
        let error_line = |e: &str| {
            e.lines()
                .find(|l| !l.trim().is_empty())
                .unwrap_or(e)
                .to_owned()
        };
        let banner = m.and_then(|m| m.load_error.as_ref()).map(|e| {
            let file = AppHome::error_file(&m.map(|m| m.dir.clone()).unwrap_or_default());
            div()
                .flex_none()
                .px(px(self.settings.px(8.)))
                .py(px(self.settings.px(4.)))
                .bg(self.token("raised"))
                .border_b_1()
                .border_color(self.token("failure"))
                .text_color(self.token("failureInk"))
                .text_size(px(self.settings.px(11.)))
                .child(SharedString::from(format!(
                    "Reload failed: {} ({})",
                    error_line(e),
                    file.display()
                )))
        });
        match m.and_then(|m| m.view.clone()) {
            Some(view) => div()
                .size_full()
                .flex()
                .flex_col()
                .children(banner)
                .child(div().flex_1().min_h_0().overflow_hidden().child(view))
                .into_any_element(),
            None => div()
                .size_full()
                .p(px(self.settings.px(16.)))
                .flex()
                .flex_col()
                .gap(px(self.settings.px(6.)))
                .bg(self.token("panel"))
                .text_color(self.token("textSoft"))
                .child(SharedString::from(format!(
                    "The `{name}` panel cannot be shown."
                )))
                .child(
                    div()
                        .text_color(self.token("failureInk"))
                        .font_family(SharedString::from(self.fonts().1))
                        .text_size(px(self.settings.px(11.)))
                        .child(SharedString::from(
                            m.and_then(|m| m.load_error.clone())
                                .unwrap_or_else(|| "Loading…".into()),
                        )),
                )
                .into_any_element(),
        }
    }

    /// The window's title bar on macOS, where the system's is transparent:
    /// the title in the theme's quiet ink over its base, just right of the
    /// traffic lights. When the layout opens with a sidebar (a row whose
    /// first node is a mod of fixed width), the bar continues the sidebar
    /// over its width and the main surface beside it, with no title, as
    /// the sidebar names the app. Dragging it moves the window; a double
    /// click zooms it.
    fn title_bar(&self) -> impl IntoElement {
        let side = match &self.layout.root.kind {
            Kind::Row(c) => c
                .first()
                .filter(|n| matches!(n.kind, Kind::Mod(_)))
                .and_then(|n| n.size.width),
            _ => None,
        };
        let bar = div()
            .id("title-bar")
            .flex_none()
            .h(px(28.))
            .w_full()
            .flex()
            .items_center()
            .bg(self.token("base"))
            .text_color(self.token("muted"))
            .text_size(px(12.))
            .font_weight(gpui::FontWeight::MEDIUM)
            .on_mouse_down(gpui::MouseButton::Left, |ev, window, _| {
                if ev.click_count == 2 {
                    window.titlebar_double_click();
                } else {
                    window.start_window_move();
                }
            });
        match side {
            Some(w) => bar
                .child(
                    div()
                        .h_full()
                        .flex_none()
                        .w(px(self.settings.px(w)))
                        .border_r_1()
                        .border_color(self.token("hairline")),
                )
                .child(div().h_full().flex_1().bg(self.token("panel"))),
            None => bar.pl(px(84.)).child(SharedString::from(self.title())),
        }
    }

    fn render_toasts(&self) -> impl IntoElement {
        div()
            .absolute()
            .bottom(px(self.settings.px(40.)))
            .right(px(self.settings.px(16.)))
            .flex()
            .flex_col()
            .gap(px(self.settings.px(6.)))
            .children(self.toasts.iter().map(|t| {
                let edge = match t.level.as_str() {
                    "error" => "failure",
                    "warning" => "signal",
                    "success" => "done",
                    _ => "hairlineStrong",
                };
                let z = |p: f32| px(self.settings.px(p));
                div()
                    .w(z(320.))
                    .flex()
                    .rounded(z(8.))
                    .overflow_hidden()
                    .bg(self.token("raised"))
                    .border_1()
                    .border_color(self.token("hairlineStrong"))
                    .text_color(self.token("text"))
                    .child(div().w(z(3.)).flex_none().bg(self.token(edge)))
                    .child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .flex()
                            .flex_col()
                            .gap(z(4.))
                            .px(z(12.))
                            .py(z(8.))
                            .child(
                                div()
                                    .font_weight(gpui::FontWeight::MEDIUM)
                                    .child(SharedString::from(t.title.clone())),
                            )
                            .children(t.body.clone().map(|b| {
                                div()
                                    .text_color(self.token("textSoft"))
                                    .text_size(z(12.))
                                    .child(SharedString::from(b))
                            })),
                    )
            }))
    }

    fn on_capture_key(&mut self, ev: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let stroke = stroke_of(ev);
        // Only cmd chords are taken before the focused element sees them, so a
        // terminal still gets ctrl-c and every plain key.
        if stroke.as_str().contains("cmd-") && self.key(stroke, window, cx) {
            cx.stop_propagation();
        }
    }

    fn on_key(&mut self, ev: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let stroke = stroke_of(ev);
        // A plain key is a binding only when nothing that takes typing has focus.
        let typing = window.focused(cx).is_some_and(|f| f != self.focus);
        if (stroke.is_chord() || !typing) && self.key(stroke, window, cx) {
            cx.stop_propagation();
        }
    }
}

impl Focusable for Frame {
    fn focus_handle(&self, _cx: &App) -> FocusHandle {
        self.focus.clone()
    }
}

impl Render for Frame {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.frames += 1;
        let s = &self.settings;
        div()
            .id("frame")
            .track_focus(&self.focus)
            .capture_key_down(cx.listener(Self::on_capture_key))
            .on_key_down(cx.listener(Self::on_key))
            .size_full()
            .relative()
            .flex()
            .flex_col()
            .bg(self.token("base"))
            .text_color(self.token("text"))
            .font_family(SharedString::from(self.fonts().0))
            .text_size(px(s.px(s.font.size)))
            .children(cfg!(target_os = "macos").then(|| self.title_bar()))
            .child(div().flex_1().min_h_0().flex().child(self.render_node(
                &self.layout.root,
                true,
                false,
            )))
            .child(self.render_toasts())
            .children(self.probe.clone().map(|v| {
                div()
                    .absolute()
                    .top_0()
                    .left_0()
                    .w(px(480.))
                    .h(px(320.))
                    .opacity(0.)
                    .overflow_hidden()
                    .child(v)
            }))
    }
}

/// Focuses the terminal view showing `terminal` on a coming frame, looking
/// again for a few frames while the mod has not drawn it yet.
fn focus_terminal_soon(shared: Rc<Shared>, terminal: String, window: &mut Window, tries: u32) {
    window.on_next_frame(move |window, cx| {
        let found = shared
            .terminals
            .borrow()
            .values()
            .find(|v| v.read(cx).terminal.as_deref() == Some(terminal.as_str()))
            .cloned();
        match found {
            Some(v) => window.focus(&Focusable::focus_handle(v.read(cx), cx), cx),
            None if tries > 0 => focus_terminal_soon(shared, terminal, window, tries - 1),
            None => {}
        }
    });
    window.refresh();
}

/// The key event as a `Stroke`.
fn stroke_of(ev: &KeyDownEvent) -> Stroke {
    let m = &ev.keystroke.modifiers;
    let mut held = Vec::new();
    for (on, name) in [
        (m.control, "ctrl"),
        (m.alt, "alt"),
        (m.shift, "shift"),
        (m.platform, "cmd"),
        (m.function, "fn"),
    ] {
        if on {
            held.push(name);
        }
    }
    Stroke::from_parts(&held, &ev.keystroke.key)
}

/// A `Stroke` as the window's key event, for driving keys from a test.
pub fn keystroke_of(stroke: &Stroke) -> gpui::Keystroke {
    let text = stroke.as_str();
    let (mods, key) = match text.rfind('-') {
        Some(i) if i + 1 < text.len() => (&text[..i], &text[i + 1..]),
        Some(i) => (&text[..i.saturating_sub(1)], "-"),
        None => ("", text),
    };
    let has = |m: &str| mods.split('-').any(|x| x == m);
    let modifiers = gpui::Modifiers {
        control: has("ctrl"),
        alt: has("alt"),
        shift: has("shift"),
        platform: has("cmd"),
        function: has("fn"),
    };
    let plain = !modifiers.control && !modifiers.alt && !modifiers.platform && !modifiers.function;
    let key_char = (plain && key.chars().count() == 1).then(|| key.to_owned());
    gpui::Keystroke {
        modifiers,
        key: key.to_owned(),
        key_char,
    }
}

/// One character as the key that types it, for `dispatch-app type`.
pub fn keystroke_of_char(ch: char) -> gpui::Keystroke {
    let key = match ch {
        ' ' => "space".to_owned(),
        c => c.to_lowercase().to_string(),
    };
    gpui::Keystroke {
        modifiers: gpui::Modifiers {
            shift: ch.is_uppercase(),
            ..gpui::Modifiers::default()
        },
        key,
        key_char: Some(ch.to_string()),
    }
}

fn first_stack(node: &Node) -> Option<Vec<String>> {
    match &node.kind {
        Kind::Stack(ms) => Some(ms.clone()),
        Kind::Row(c) | Kind::Column(c) => c.iter().find_map(first_stack),
        Kind::Mod(_) => None,
    }
}

/// The layout as `status` shows it: the tree with what each place shows.
fn tree_json(node: &Node, frame: &Frame) -> Value {
    match &node.kind {
        Kind::Row(c) => json!({"row": c.iter().map(|n| tree_json(n, frame)).collect::<Vec<_>>()}),
        Kind::Column(c) => {
            json!({"column": c.iter().map(|n| tree_json(n, frame)).collect::<Vec<_>>()})
        }
        Kind::Mod(m) => json!({"mod": m}),
        Kind::Stack(ms) => {
            json!({"stack": ms, "shows": frame.visible.get(&ms[0]).unwrap_or(&ms[0])})
        }
    }
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

fn command_name(c: &AppCommand) -> &'static str {
    match c {
        AppCommand::AddProject => "app.addProject",
        AppCommand::Area { .. } => "app.area",
        AppCommand::Revert { .. } => "app.revert",
        AppCommand::Undo { .. } => "app.undo",
        AppCommand::Customize { .. } => "app.customize",
        AppCommand::Quit => "app.quit",
        AppCommand::HubInstall { .. } => "hub.install",
        AppCommand::HubPreview { .. } => "hub.preview",
        AppCommand::HubRefresh => "hub.refresh",
        AppCommand::HubRemove { .. } => "hub.remove",
        AppCommand::BrowserOpen { .. } => "browser.open",
        AppCommand::ClipboardCopy { .. } => "clipboard.copy",
        AppCommand::CoreRetry => "core.retry",
        AppCommand::LayoutReset => "layout.reset",
        AppCommand::LayoutUse { .. } => "layout.use",
        AppCommand::ModReload { .. } => "mod.reload",
        AppCommand::PanelBack => "panel.back",
        AppCommand::PanelShow { .. } => "panel.show",
        AppCommand::RunOpen { .. } => "run.open",
        AppCommand::SessionOpen { .. } => "session.open",
        AppCommand::SettingsSet { .. } => "settings.set",
        AppCommand::TaskOpen { .. } => "task.open",
        AppCommand::TerminalOpen { .. } => "terminal.open",
        AppCommand::Toast { .. } => "toast",
        AppCommand::UpdateCheck => "update.check",
        AppCommand::UpdateInstall => "update.install",
        AppCommand::ZoomIn => "zoom.in",
        AppCommand::ZoomOut => "zoom.out",
        AppCommand::ZoomReset => "zoom.reset",
    }
}

/// Every bound command must exist; a typo in keys.json is an error like any other.
fn check_bound_commands(k: &Keymap) -> Result<(), String> {
    for b in k.commands() {
        app_core::commands::parse(&b.command, &b.args)
            .map_err(|e| format!("a key's command: {e}"))?;
    }
    Ok(())
}

/// What a waiting item asks, in a person's words, for its toast: the task's
/// title, then what it needs ("Needs your approval to run …"). The core's
/// own line names everything by id, on purpose; the app says it for people.
fn needs_words(item: &Value, mirror: &Mirror) -> String {
    let title = item["task"].as_str().and_then(|id| {
        mirror
            .list("tasks")
            .iter()
            .find(|t| t["id"] == id)
            .and_then(|t| t["fields"]["title"].as_str())
            .map(str::to_owned)
    });
    let asked = &item["asked"];
    let text = asked["text"].as_str();
    let says = match (item["kind"].as_str(), asked["tool"].as_str(), text) {
        (Some("gate"), Some("Bash"), Some(t)) => format!("Needs your approval to run {t}"),
        (Some("gate"), Some(tool), Some(t)) => format!("Needs your approval to use {tool}: {t}"),
        (Some("gate"), _, _) => "Needs your approval".to_owned(),
        (Some("question"), _, Some(t)) => format!("Asks: {t}"),
        (Some("review"), _, _) => "Is ready to merge".to_owned(),
        (Some("failed"), _, _) => "Failed; retry it or let it go".to_owned(),
        _ => item["todo"].as_str().unwrap_or("").to_owned(),
    };
    match title {
        Some(title) => {
            let mut chars = says.chars();
            let lower: String = chars
                .next()
                .map(|c| c.to_lowercase().chain(chars).collect())
                .unwrap_or_default();
            format!("{title}: {lower}")
        }
        None => says,
    }
}

/// The person's theme files and when each last changed, so an edit to any
/// of them rebuilds the theme.
fn theme_stamps(home: &AppHome) -> Vec<(String, FileStamp)> {
    let mut out: Vec<(String, FileStamp)> = std::fs::read_dir(home.root.join("themes"))
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .map(|p| (p.display().to_string(), FileStamp::of(&p)))
        .collect();
    out.sort_by(|a, b| a.0.cmp(&b.0));
    out
}

/// The settings on disk, for what is needed before the window exists.
pub fn settings_on_disk(home: &AppHome) -> Option<Settings> {
    let (mine, theirs) = home.layered("settings.json");
    Settings::resolve(&read_json(&theirs).ok()?, &read_json(&mine).ok()?).ok()
}

fn builtin_layout() -> &'static str {
    std::str::from_utf8(shipped::file("layouts/default.json").expect("a shipped default layout"))
        .expect("UTF-8")
}

fn shipped_json(path: &str) -> Value {
    shipped::file(path)
        .and_then(|b| serde_json::from_slice(b).ok())
        .unwrap_or_else(|| json!({}))
}

/// A JSON file, `{}` when it does not exist.
fn read_json(path: &std::path::Path) -> Result<Value, String> {
    match std::fs::read_to_string(path) {
        Ok(t) => serde_json::from_str(&t).map_err(|e| format!("{}: {e}", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(json!({})),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

/// Writes `<file>.error` with the reason, or removes it.
fn note_error(path: &std::path::Path, error: Option<&str>) {
    let file = AppHome::error_file(path);
    match error {
        Some(e) => {
            let text = format!("{e}\n\nThe last good version is in use until this is fixed.\n");
            if std::fs::read_to_string(&file).ok().as_deref() != Some(text.as_str()) {
                std::fs::write(&file, text).ok();
            }
        }
        None => {
            std::fs::remove_file(&file).ok();
        }
    }
}

fn remove_path(v: &mut Value, path: &str) {
    let mut keys: Vec<&str> = path.split('.').collect();
    let Some(last) = keys.pop() else { return };
    let mut at = v;
    for k in keys {
        match at.get_mut(k) {
            Some(next) => at = next,
            None => return,
        }
    }
    if let Value::Object(o) = at {
        o.remove(last);
    }
}

fn round2(x: f32) -> f32 {
    (x * 100.0).round() / 100.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keystrokes_round_trip_through_the_window_form() {
        for k in ["cmd-escape", "g", "cmd-shift-k", "cmd--", "ctrl-c", "cmd-="] {
            let s = Stroke::parse(k).unwrap();
            let ks = keystroke_of(&s);
            let m = &ks.modifiers;
            let mut held = Vec::new();
            for (on, name) in [
                (m.control, "ctrl"),
                (m.alt, "alt"),
                (m.shift, "shift"),
                (m.platform, "cmd"),
            ] {
                if on {
                    held.push(name);
                }
            }
            assert_eq!(Stroke::from_parts(&held, &ks.key), s, "{k}");
        }
    }

    #[test]
    fn colors_read_six_and_eight_digits() {
        assert_eq!(color("#ffffff"), rgba(0xffff_ffff).into());
        assert_eq!(color("#00000080"), rgba(0x0000_0080).into());
    }

    #[test]
    fn removing_a_setting_leaves_the_rest() {
        let mut v = json!({"zoom": 2, "font": {"size": 14, "mono": "x"}});
        remove_path(&mut v, "font.size");
        remove_path(&mut v, "no.such");
        assert_eq!(v, json!({"zoom": 2, "font": {"mono": "x"}}));
    }
}
