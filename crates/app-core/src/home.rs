//! The app folder: the interface, as files.
//!
//! ```text
//! <home>/                     $DISPATCH_APP_HOME, else ~/.local/share/dispatch/app
//!   AGENTS.md                 the guide, written on every start
//!   dispatch.d.ts …           the mod API's types, written on every start
//!   keys.json  settings.json  yours: laid over the shipped ones, never overwritten
//!   layouts/<name>.json       yours
//!   mods/<name>/main.js       yours
//!   themes/<name>.json        yours: laid over the shipped theme of that name
//!   shipped/                  replaced on every start; do not edit
//!     keys.json settings.json layouts/ mods/ themes/ fonts/
//!   state/                    what mods keep (their own storage)
//!   app.sock                  where `dispatch-app status` and friends reach the window
//! ```
//!
//! A name is looked up in your folders first, then in `shipped/`, so a copy of
//! a shipped mod or layout under the same name replaces it.

use std::path::{Path, PathBuf};

use crate::layout::valid_name;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppHome {
    pub root: PathBuf,
}

/// Whose a mod or layout is.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Origin {
    /// Yours: never written by the app.
    Personal,
    /// The app's: replaced on update.
    Shipped,
}

/// A mod or layout as `dispatch-app ls` lists it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct Entry {
    pub name: String,
    pub origin: Origin,
    pub path: PathBuf,
    /// A personal one with a shipped one of the same name under it.
    pub overrides: bool,
    /// The reason the last load failed, from the `.error` file beside it.
    pub error: Option<String>,
}

impl AppHome {
    pub fn new(root: impl Into<PathBuf>) -> AppHome {
        AppHome { root: root.into() }
    }

    /// `$DISPATCH_APP_HOME`, else `app` under the data root
    /// (`~/.local/share/dispatch/app`), beside the core's `core`.
    pub fn from_env() -> AppHome {
        AppHome::new(app_home(
            std::env::var_os("DISPATCH_APP_HOME"),
            &core_client::home::data_root(),
        ))
    }

    /// One line when the person's own files are still at the old default
    /// folder and nothing is at this one yet, so the app would start without
    /// them. Nothing is moved. `None` when `DISPATCH_APP_HOME` is set.
    pub fn moved_notice(&self) -> Option<String> {
        if std::env::var_os("DISPATCH_APP_HOME").is_some() {
            return None;
        }
        app_notice(&old_app_home(&std::env::home_dir()?), &self.root)
    }

    pub fn shipped(&self) -> PathBuf {
        self.root.join("shipped")
    }

    pub fn socket(&self) -> PathBuf {
        self.root.join("app.sock")
    }

    pub fn state(&self) -> PathBuf {
        self.root.join("state")
    }

    pub fn guide(&self) -> PathBuf {
        self.root.join("AGENTS.md")
    }

    /// The person's file for a theme, `themes/<name>.json`, or `None` for a name
    /// that could leave the folder.
    pub fn theme_file(&self, name: &str) -> Option<PathBuf> {
        valid_name(name).then(|| self.root.join("themes").join(format!("{name}.json")))
    }

    /// The person's file and the shipped one, for `keys.json` or `settings.json`.
    pub fn layered(&self, file: &str) -> (PathBuf, PathBuf) {
        (self.root.join(file), self.shipped().join(file))
    }

    /// A mod's folder: yours if you have one, else the shipped one.
    pub fn mod_dir(&self, name: &str) -> Option<(PathBuf, Origin)> {
        self.find("mods", name, "")
    }

    /// A layout's file: yours if you have one, else the shipped one.
    pub fn layout_file(&self, name: &str) -> Option<(PathBuf, Origin)> {
        self.find("layouts", name, ".json")
    }

    fn find(&self, kind: &str, name: &str, ext: &str) -> Option<(PathBuf, Origin)> {
        if !valid_name(name) {
            return None;
        }
        let file = format!("{name}{ext}");
        let mine = self.root.join(kind).join(&file);
        if mine.exists() {
            return Some((mine, Origin::Personal));
        }
        let shipped = self.shipped().join(kind).join(&file);
        shipped.exists().then_some((shipped, Origin::Shipped))
    }

    /// Where the reason a file failed to load is written: beside it, as
    /// `<name>.error` (`mods/board.error` for `mods/board/`).
    pub fn error_file(path: &Path) -> PathBuf {
        let name = path
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default();
        let name = if path.extension().is_some_and(|e| e == "json")
            && matches!(name.as_str(), "keys" | "settings")
        {
            format!("{name}.json")
        } else {
            name
        };
        path.with_file_name(format!("{name}.error"))
    }

    /// Every mod, yours and shipped, by name.
    pub fn mods(&self) -> Vec<Entry> {
        self.entries("mods", "")
    }

    /// Every layout, yours and shipped, by name.
    pub fn layouts(&self) -> Vec<Entry> {
        self.entries("layouts", ".json")
    }

    fn entries(&self, kind: &str, ext: &str) -> Vec<Entry> {
        let names = |dir: PathBuf| -> Vec<String> {
            let mut out: Vec<String> = std::fs::read_dir(dir)
                .into_iter()
                .flatten()
                .flatten()
                .filter_map(|e| {
                    let name = e.file_name().to_string_lossy().into_owned();
                    let name = if ext.is_empty() {
                        e.path().is_dir().then_some(name)?
                    } else {
                        name.strip_suffix(ext)?.to_owned()
                    };
                    valid_name(&name).then_some(name)
                })
                .collect();
            out.sort();
            out
        };
        let mine = names(self.root.join(kind));
        let shipped = names(self.shipped().join(kind));
        let mut out = Vec::new();
        for name in mine
            .iter()
            .chain(shipped.iter().filter(|n| !mine.contains(n)))
        {
            let (path, origin) = self.find(kind, name, ext).expect("listed above");
            let error = std::fs::read_to_string(AppHome::error_file(&path)).ok();
            out.push(Entry {
                name: name.clone(),
                overrides: origin == Origin::Personal && shipped.contains(name),
                origin,
                path,
                error,
            });
        }
        out.sort_by(|a, b| a.name.cmp(&b.name));
        out
    }
}

/// The app folder: `DISPATCH_APP_HOME` when set, else `<data root>/app`.
pub fn app_home(set: Option<std::ffi::OsString>, data_root: &Path) -> PathBuf {
    set.map_or_else(|| data_root.join("app"), PathBuf::from)
}

/// The app folder's default through 1.0.1.
pub fn old_app_home(user_home: &Path) -> PathBuf {
    user_home.join(".config").join("dispatch-app")
}

/// What in an app folder is the person's own; the rest the app rewrites.
const YOURS: [&str; 6] = [
    "settings.json",
    "keys.json",
    "layouts",
    "mods",
    "themes",
    "state",
];

/// `moved_notice` once the folder is known to be the default: `old` holds
/// something of the person's and `new` does not exist yet.
pub fn app_notice(old: &Path, new: &Path) -> Option<String> {
    let had = YOURS.iter().any(|name| old.join(name).exists());
    if new == old || !had || new.exists() {
        return None;
    }
    Some(format!(
        "The app folder is now {}; your settings and mods are still in {} (not moved). \
         To keep using them, set DISPATCH_APP_HOME={} or move them.",
        new.display(),
        old.display(),
        old.display()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_env_app_home_wins_over_the_default() {
        let root = Path::new("/data/dispatch");
        assert_eq!(app_home(Some("/mine".into()), root), PathBuf::from("/mine"));
        assert_eq!(app_home(None, root), PathBuf::from("/data/dispatch/app"));
    }

    #[test]
    fn the_default_app_home_is_not_the_old_one() {
        let user = Path::new("/Users/ada");
        let root = core_client::home::data_root_from(None, Some(user.into())).unwrap();
        assert_eq!(
            app_home(None, &root),
            PathBuf::from("/Users/ada/.local/share/dispatch/app")
        );
        assert_ne!(app_home(None, &root), old_app_home(user));
    }

    #[test]
    fn files_left_at_the_old_default_are_named_with_both_paths() {
        let tmp = tempfile::tempdir().unwrap();
        let (old, new) = (tmp.path().join("old"), tmp.path().join("new"));
        assert_eq!(app_notice(&old, &new), None);

        // Only what the app writes itself is not worth a word.
        std::fs::create_dir_all(old.join("shipped")).unwrap();
        std::fs::write(old.join("AGENTS.md"), "").unwrap();
        assert_eq!(app_notice(&old, &new), None);

        std::fs::write(old.join("settings.json"), "{}").unwrap();
        let line = app_notice(&old, &new).expect("a notice");
        assert!(!line.contains('\n'));
        assert!(line.contains(&new.display().to_string()), "{line}");
        assert!(line.contains(&old.display().to_string()), "{line}");

        std::fs::create_dir_all(&new).unwrap();
        assert_eq!(app_notice(&old, &new), None);
    }

    #[test]
    fn yours_come_before_shipped_ones_of_the_same_name() {
        let dir = tempfile::tempdir().unwrap();
        let home = AppHome::new(dir.path());
        std::fs::create_dir_all(home.shipped().join("mods/board")).unwrap();
        std::fs::create_dir_all(home.shipped().join("mods/task")).unwrap();
        std::fs::create_dir_all(home.root.join("mods/board")).unwrap();
        std::fs::create_dir_all(home.root.join("mods/blocked")).unwrap();
        std::fs::write(home.root.join("mods/blocked.error"), "SyntaxError").unwrap();
        assert_eq!(home.mod_dir("board").unwrap().1, Origin::Personal);
        assert_eq!(home.mod_dir("task").unwrap().1, Origin::Shipped);
        assert_eq!(home.mod_dir("../etc"), None);
        let listed: Vec<(String, Origin, bool, bool)> = home
            .mods()
            .into_iter()
            .map(|e| (e.name, e.origin, e.overrides, e.error.is_some()))
            .collect();
        assert_eq!(
            listed,
            [
                ("blocked".into(), Origin::Personal, false, true),
                ("board".into(), Origin::Personal, true, false),
                ("task".into(), Origin::Shipped, false, false),
            ]
        );
    }

    #[test]
    fn errors_are_written_beside_what_failed() {
        assert_eq!(
            AppHome::error_file(Path::new("/h/mods/board")),
            Path::new("/h/mods/board.error")
        );
        assert_eq!(
            AppHome::error_file(Path::new("/h/layouts/wide.json")),
            Path::new("/h/layouts/wide.error")
        );
        assert_eq!(
            AppHome::error_file(Path::new("/h/keys.json")),
            Path::new("/h/keys.json.error")
        );
    }
}
