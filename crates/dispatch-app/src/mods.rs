//! The mod host: loads a mod from its folder, keeps it drawn, reloads it when
//! its files change, and keeps the last good version when a change is broken.
//!
//! gpui-shell has its own watcher, but it keeps the reason a reload failed
//! private to the view, and the spec wants it written beside the file. So the
//! host watches and reloads itself: a change loads a fresh copy of the mod;
//! only when that succeeds does it replace the panel. Either way the reason
//! goes into `<name>.error` beside the mod's folder, or the file is removed.
//! Errors thrown while drawing are caught by gpui-shell (the last good frame
//! stays) and read back here through `ScriptView::build_error`.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::time::SystemTime;

use app_core::{AppHome, Origin};
use gpui::{App, Entity, Window};
use gpui_shell::{ScriptView, ShellRuntime};

/// What a mod's files looked like when last loaded: the newest change and
/// the file count, so a save, a new file or a removed one all count.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Stamp {
    dir: PathBuf,
    newest: Option<SystemTime>,
    files: usize,
}

impl Stamp {
    pub fn of(dir: &Path) -> Stamp {
        let mut stamp = Stamp {
            dir: dir.to_path_buf(),
            newest: None,
            files: 0,
        };
        stamp.scan(dir, 0);
        stamp
    }

    fn scan(&mut self, dir: &Path, depth: usize) {
        if depth > 4 {
            return;
        }
        for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let p = e.path();
            if p.is_dir() {
                self.scan(&p, depth + 1);
            } else if p
                .extension()
                .is_some_and(|x| x == "js" || x == "mjs" || x == "json")
            {
                self.files += 1;
                let t = e.metadata().and_then(|m| m.modified()).ok();
                self.newest = self.newest.max(t);
            }
        }
    }
}

/// One mod as the window holds it.
pub struct Mounted {
    pub dir: PathBuf,
    pub origin: Origin,
    pub stamp: Stamp,
    /// The last version that loaded. `None` until one has.
    pub view: Option<Entity<ScriptView>>,
    /// Why the newest files did not load, while they do not.
    pub load_error: Option<String>,
    /// Why the last draw failed, while it does.
    pub render_error: Option<String>,
    /// How many times it has loaded, the first included.
    pub loads: u64,
}

impl std::fmt::Debug for Mounted {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Mounted")
            .field("dir", &self.dir)
            .field("load_error", &self.load_error)
            .field("render_error", &self.render_error)
            .field("loads", &self.loads)
            .finish_non_exhaustive()
    }
}

pub struct Mods {
    pub runtime: Rc<ShellRuntime>,
    pub home: AppHome,
    pub mounted: BTreeMap<String, Mounted>,
}

impl std::fmt::Debug for Mods {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Mods")
            .field("mounted", &self.mounted)
            .finish_non_exhaustive()
    }
}

/// Loads and mounts the mod in `dir`, or says why not, with file, line and column.
pub fn load(
    runtime: &Rc<ShellRuntime>,
    dir: &Path,
    window: &mut Window,
    cx: &mut App,
) -> Result<Entity<ScriptView>, String> {
    if !dir.join("main.js").is_file() {
        return Err(format!("{} has no main.js", dir.display()));
    }
    let app = runtime
        .load_application(dir, "main.js")
        .map_err(|e| format!("{e:#}"))?;
    runtime
        .mount_application(&app, window, cx)
        .map_err(|e| format!("{e:#}"))
}

impl Mods {
    /// Mounts `name` if it is not yet. A mod with no folder is mounted as an
    /// error, so the panel says what is missing.
    pub fn ensure(&mut self, name: &str, window: &mut Window, cx: &mut App) {
        if !self.mounted.contains_key(name) {
            self.reload(name, window, cx);
        }
    }

    /// Loads `name` from its current folder. On failure the last good view stays.
    pub fn reload(&mut self, name: &str, window: &mut Window, cx: &mut App) {
        let found = self.home.mod_dir(name);
        let (dir, origin) = found
            .clone()
            .unwrap_or_else(|| (self.home.root.join("mods").join(name), Origin::Personal));
        let result = match found {
            Some(_) => load(&self.runtime, &dir, window, cx),
            None => Err(format!(
                "no mod `{name}`: neither {} nor {} exists",
                self.home.root.join("mods").join(name).display(),
                self.home.shipped().join("mods").join(name).display()
            )),
        };
        let entry = self
            .mounted
            .entry(name.to_owned())
            .or_insert_with(|| Mounted {
                dir: dir.clone(),
                origin,
                stamp: Stamp::default(),
                view: None,
                load_error: None,
                render_error: None,
                loads: 0,
            });
        entry.stamp = Stamp::of(&dir);
        entry.dir = dir;
        entry.origin = origin;
        match result {
            Ok(view) => {
                entry.view = Some(view);
                entry.load_error = None;
                entry.render_error = None;
                entry.loads += 1;
            }
            Err(e) => entry.load_error = Some(e),
        }
        write_error(entry);
    }

    /// Reloads every mounted mod whose files changed (or whose folder did,
    /// as when a personal copy appears over a shipped one), and notes draw
    /// errors. Returns whether anything changed.
    pub fn poll(&mut self, window: &mut Window, cx: &mut App) -> bool {
        let mut changed = Vec::new();
        for (name, m) in &self.mounted {
            let dir = self.home.mod_dir(name).map(|(d, _)| d);
            let moved = dir.as_ref().is_some_and(|d| *d != m.dir);
            if moved || Stamp::of(dir.as_deref().unwrap_or(&m.dir)) != m.stamp {
                changed.push(name.clone());
            }
        }
        for name in &changed {
            self.reload(name, window, cx);
        }
        let mut any = !changed.is_empty();
        for m in self.mounted.values_mut() {
            let err = m
                .view
                .as_ref()
                .and_then(|v| v.read(cx).build_error().map(str::to_owned));
            if err != m.render_error {
                m.render_error = err;
                write_error(m);
                any = true;
            }
        }
        any
    }

    /// Asks every mod to read the model again and draw.
    pub fn refresh_all(&self, cx: &mut App) {
        for m in self.mounted.values() {
            if let Some(v) = &m.view {
                v.update(cx, gpui_shell::ScriptView::refresh);
            }
        }
    }
}

/// Keeps `<name>.error` in step: the reason while there is one, no file otherwise.
fn write_error(m: &Mounted) {
    let file = AppHome::error_file(&m.dir);
    let reason = match (&m.load_error, &m.render_error) {
        (Some(e), _) => Some(format!(
            "Load failed; the last good version is still shown.\n\n{e}\n"
        )),
        (None, Some(e)) => Some(format!(
            "Render failed; the last good frame is still shown.\n\n{e}\n"
        )),
        (None, None) => None,
    };
    match reason {
        Some(r) => {
            if std::fs::read_to_string(&file).ok().as_deref() != Some(r.as_str()) {
                std::fs::write(&file, r).ok();
            }
        }
        None => {
            std::fs::remove_file(&file).ok();
        }
    }
}
