//! The app folder: the interface, as files.
//!
//! ```text
//! <home>/                     $DISPATCH_APP_HOME, else ~/.config/dispatch-app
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

    /// `$DISPATCH_APP_HOME`, else `~/.config/dispatch-app`.
    pub fn from_env() -> AppHome {
        AppHome::new(std::env::var_os("DISPATCH_APP_HOME").map_or_else(
            || {
                std::env::home_dir()
                    .unwrap_or_default()
                    .join(".config")
                    .join("dispatch-app")
            },
            PathBuf::from,
        ))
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

#[cfg(test)]
mod tests {
    use super::*;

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
