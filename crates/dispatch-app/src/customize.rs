//! The Customize area's host side: what the app folder holds, mod by mod and
//! theme by theme (`files()`), what changed in it while the window is open
//! (`changes()`), and putting a change back (`app.undo`) or a file back to
//! the shipped one (`app.revert`).
//!
//! The window already reloads what is saved; this only watches the person's
//! own files (never `shipped/`) so the area can say what just changed and
//! keep each file's text from before, which is what makes undo possible
//! without git. It keeps the last `KEEP` changes, for this window's life.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use app_core::layout::valid_name;
use app_core::theme::Theme;
use app_core::{AppHome, Origin};
use serde_json::{Value, json};

/// How many changes the area remembers.
const KEEP: usize = 60;
/// The largest file whose text is kept for undo.
const KEEP_TEXT: u64 = 512 * 1024;
/// The files under a mod's folder that count.
const MOD_FILES: &[&str] = &["js", "mjs", "json", "svg"];

/// What a changed file belongs to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    Mod,
    Theme,
    Layout,
    Keys,
    Settings,
}

impl Kind {
    pub fn word(self) -> &'static str {
        match self {
            Kind::Mod => "mod",
            Kind::Theme => "theme",
            Kind::Layout => "layout",
            Kind::Keys => "keys",
            Kind::Settings => "settings",
        }
    }

    pub fn parse(word: &str) -> Option<Kind> {
        [
            Kind::Mod,
            Kind::Theme,
            Kind::Layout,
            Kind::Keys,
            Kind::Settings,
        ]
        .into_iter()
        .find(|k| k.word() == word)
    }
}

/// One file of a change: where, how, and its text before (none when it
/// did not exist, or was too large or not text).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FileChange {
    /// Relative to the app folder, `mods/board/main.js`.
    pub path: String,
    /// `added`, `changed` or `removed`.
    pub how: &'static str,
    pub before: Option<String>,
    /// Whether the file existed before: an added file has nothing to keep.
    pub existed: bool,
}

/// What one look at the folder found changed in one mod, theme, layout,
/// `keys.json` or `settings.json`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Change {
    pub n: u64,
    pub at_ms: u64,
    pub kind: Kind,
    pub name: String,
    pub files: Vec<FileChange>,
    /// Set when the app made the change itself: "Undo of 4", "Back to shipped".
    pub by: Option<String>,
    /// Whether it has been undone since.
    pub undone: bool,
}

impl Change {
    /// Whether every file's earlier state is known, so undo can restore it.
    pub fn undoable(&self) -> bool {
        !self.undone && self.files.iter().all(|f| !f.existed || f.before.is_some())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Known {
    stamp: Option<(SystemTime, u64)>,
    text: Option<String>,
}

/// The person's files as last seen, and what changed since the window opened.
#[derive(Debug, Default)]
pub struct Live {
    known: BTreeMap<String, Known>,
    pub log: Vec<Change>,
    next: u64,
    seeded: bool,
}

impl Live {
    /// Looks at the person's files; logs what changed since the last look,
    /// grouped by what it belongs to. The first look only learns them.
    /// Returns whether anything changed.
    pub fn scan(&mut self, home: &AppHome) -> bool {
        self.scan_by(home, None)
    }

    fn scan_by(&mut self, home: &AppHome, by: Option<&str>) -> bool {
        let now = watched(home);
        let mut groups: BTreeMap<(Kind, String), Vec<FileChange>> = BTreeMap::new();
        let mut seen = BTreeMap::new();
        for rel in &now {
            let path = home.root.join(rel);
            let stamp = stamp_of(&path);
            let before = self.known.get(rel);
            let unchanged = before.is_some_and(|k| k.stamp == stamp);
            let known = if unchanged {
                before.cloned().unwrap_or(Known { stamp, text: None })
            } else {
                Known {
                    stamp,
                    text: text_of(&path),
                }
            };
            if self.seeded
                && !unchanged
                && before.is_none_or(|b| b.text.is_none() || b.text != known.text)
                && let Some(target) = target_of(rel)
            {
                groups.entry(target).or_default().push(FileChange {
                    path: rel.clone(),
                    how: if before.is_some() { "changed" } else { "added" },
                    before: before.and_then(|b| b.text.clone()),
                    existed: before.is_some(),
                });
            }
            seen.insert(rel.clone(), known);
        }
        if self.seeded {
            for (rel, k) in &self.known {
                if !seen.contains_key(rel)
                    && let Some(target) = target_of(rel)
                {
                    groups.entry(target).or_default().push(FileChange {
                        path: rel.clone(),
                        how: "removed",
                        before: k.text.clone(),
                        existed: true,
                    });
                }
            }
        }
        self.known = seen;
        self.seeded = true;
        let any = !groups.is_empty();
        let at_ms = now_ms();
        for ((kind, name), files) in groups {
            self.next += 1;
            self.log.push(Change {
                n: self.next,
                at_ms,
                kind,
                name,
                files,
                by: by.map(str::to_owned),
                undone: false,
            });
        }
        if self.log.len() > KEEP {
            let extra = self.log.len() - KEEP;
            self.log.drain(..extra);
        }
        any
    }

    /// Puts change `n` back: each file to its text before, an added one
    /// removed. Logs that as a change of its own.
    pub fn undo(&mut self, home: &AppHome, n: u64) -> Result<String, String> {
        // Whatever changed since the last look is learned first, so the undo
        // is not mistaken for it.
        self.scan(home);
        let change = self
            .log
            .iter()
            .find(|c| c.n == n)
            .cloned()
            .ok_or_else(|| format!("no change {n} (the area keeps the last {KEEP})"))?;
        if change.undone {
            return Err(format!("change {n} is already undone"));
        }
        if !change.undoable() {
            return Err(format!(
                "change {n} cannot be undone: a file was too large or not text"
            ));
        }
        for f in &change.files {
            let path = home.root.join(&f.path);
            match &f.before {
                Some(text) => {
                    if let Some(dir) = path.parent() {
                        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
                    }
                    std::fs::write(&path, text).map_err(|e| format!("{}: {e}", f.path))?;
                }
                None => match std::fs::remove_file(&path) {
                    Ok(()) => {}
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                    Err(e) => return Err(format!("{}: {e}", f.path)),
                },
            }
        }
        if change.kind == Kind::Mod {
            remove_empty(&home.root.join("mods").join(&change.name));
        }
        if let Some(c) = self.log.iter_mut().find(|c| c.n == n) {
            c.undone = true;
        }
        self.scan_by(home, Some(&format!("Undo of {n}")));
        Ok(format!("Undid {} {}", change.kind.word(), change.name))
    }

    /// Takes the person's copy of a mod, theme, layout, `keys.json` or
    /// `settings.json` out of the way, so the shipped one (or none) is used.
    /// The copy is kept under `state/reverted/`, and undo puts it back.
    pub fn revert(&mut self, home: &AppHome, kind: Kind, name: &str) -> Result<String, String> {
        self.scan(home);
        let path = personal_path(home, kind, name)?;
        if !path.exists() {
            return Err(format!("you have no {} `{name}` of your own", kind.word()));
        }
        let keep =
            home.state()
                .join("reverted")
                .join(format!("{}-{}-{name}", now_ms(), kind.word()));
        std::fs::create_dir_all(&keep).map_err(|e| e.to_string())?;
        let file_name = path.file_name().map(PathBuf::from).unwrap_or_default();
        std::fs::rename(&path, keep.join(&file_name))
            .or_else(|_| copy_then_remove(&path, &keep.join(&file_name)))
            .map_err(|e| format!("{}: {e}", path.display()))?;
        std::fs::remove_file(AppHome::error_file(&path)).ok();
        self.scan_by(home, Some("Back to shipped"));
        let shipped = match kind {
            Kind::Mod => home.shipped().join("mods").join(name).exists(),
            Kind::Theme => app_core::theme::SHIPPED.contains(&name),
            Kind::Layout => home
                .shipped()
                .join("layouts")
                .join(format!("{name}.json"))
                .exists(),
            Kind::Keys | Kind::Settings => true,
        };
        Ok(if shipped {
            format!("The shipped {} {name} is back", kind.word())
        } else {
            format!("Removed your {} {name}", kind.word())
        })
    }

    /// The number of the newest change, 0 before any.
    pub fn latest(&self) -> u64 {
        self.log.last().map_or(0, |c| c.n)
    }

    /// The mods changed after change `n`.
    pub fn mods_changed_since(&self, n: u64) -> Vec<String> {
        self.log
            .iter()
            .filter(|c| c.n > n && c.kind == Kind::Mod)
            .map(|c| c.name.clone())
            .collect()
    }

    /// The log, newest first, as `changes()` hands it to mods. `status`
    /// says whether what changed loads now.
    pub fn to_json(&self, status: &dyn Fn(Kind, &str) -> Value) -> Value {
        Value::Array(
            self.log
                .iter()
                .rev()
                .map(|c| {
                    json!({
                        "n": c.n,
                        "atMs": c.at_ms,
                        "kind": c.kind.word(),
                        "name": c.name,
                        "by": c.by,
                        "undone": c.undone,
                        "undoable": c.undoable(),
                        "files": c.files.iter().map(|f| json!({"path": f.path, "how": f.how})).collect::<Vec<_>>(),
                        "status": status(c.kind, &c.name),
                    })
                })
                .collect(),
        )
    }
}

/// The person's file or folder for a mod, theme, layout, keys or settings.
fn personal_path(home: &AppHome, kind: Kind, name: &str) -> Result<PathBuf, String> {
    let named = |dir: &str, ext: &str| {
        valid_name(name)
            .then(|| home.root.join(dir).join(format!("{name}{ext}")))
            .ok_or_else(|| format!("`{name}` is not a name"))
    };
    match kind {
        Kind::Mod => named("mods", ""),
        Kind::Theme => named("themes", ".json"),
        Kind::Layout => named("layouts", ".json"),
        Kind::Keys => Ok(home.root.join("keys.json")),
        Kind::Settings => Ok(home.root.join("settings.json")),
    }
}

/// The files watched, relative to the app folder: every file of the
/// person's mods, their themes and layouts, `keys.json` and `settings.json`.
fn watched(home: &AppHome) -> Vec<String> {
    let mut out = Vec::new();
    for e in std::fs::read_dir(home.root.join("mods"))
        .into_iter()
        .flatten()
        .flatten()
    {
        let name = e.file_name().to_string_lossy().into_owned();
        if e.path().is_dir() && valid_name(&name) {
            walk(&e.path(), &format!("mods/{name}"), 0, &mut out);
        }
    }
    for dir in ["themes", "layouts"] {
        for e in std::fs::read_dir(home.root.join(dir))
            .into_iter()
            .flatten()
            .flatten()
        {
            let file = e.file_name().to_string_lossy().into_owned();
            if file
                .strip_suffix(".json")
                .is_some_and(|n| valid_name(n) && e.path().is_file())
            {
                out.push(format!("{dir}/{file}"));
            }
        }
    }
    for file in ["keys.json", "settings.json"] {
        if home.root.join(file).is_file() {
            out.push(file.to_owned());
        }
    }
    out.sort();
    out
}

fn walk(dir: &Path, rel: &str, depth: usize, out: &mut Vec<String>) {
    if depth > 4 {
        return;
    }
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let p = e.path();
        if p.is_dir() {
            walk(&p, &format!("{rel}/{name}"), depth + 1, out);
        } else if p
            .extension()
            .is_some_and(|x| MOD_FILES.iter().any(|m| x == *m))
        {
            out.push(format!("{rel}/{name}"));
        }
    }
}

/// What a watched file belongs to: `mods/board/main.js` is the mod `board`.
fn target_of(rel: &str) -> Option<(Kind, String)> {
    let mut parts = rel.splitn(3, '/');
    match (parts.next()?, parts.next(), parts.next()) {
        ("mods", Some(name), Some(_)) => Some((Kind::Mod, name.to_owned())),
        ("themes", Some(file), None) => Some((Kind::Theme, file.strip_suffix(".json")?.to_owned())),
        ("layouts", Some(file), None) => {
            Some((Kind::Layout, file.strip_suffix(".json")?.to_owned()))
        }
        ("keys.json", None, None) => Some((Kind::Keys, "keys".into())),
        ("settings.json", None, None) => Some((Kind::Settings, "settings".into())),
        _ => None,
    }
}

fn stamp_of(path: &Path) -> Option<(SystemTime, u64)> {
    std::fs::metadata(path)
        .ok()
        .and_then(|m| Some((m.modified().ok()?, m.len())))
}

fn text_of(path: &Path) -> Option<String> {
    let len = std::fs::metadata(path).ok()?.len();
    if len > KEEP_TEXT {
        return None;
    }
    std::fs::read_to_string(path).ok()
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(u64::MAX))
}

/// Removes `dir` and the folders under it that hold no files.
fn remove_empty(dir: &Path) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        if e.path().is_dir() {
            remove_empty(&e.path());
        }
    }
    std::fs::remove_dir(dir).ok();
}

fn copy_then_remove(from: &Path, to: &Path) -> std::io::Result<()> {
    if from.is_dir() {
        std::fs::create_dir_all(to)?;
        for e in std::fs::read_dir(from)? {
            let e = e?;
            copy_then_remove(&e.path(), &to.join(e.file_name()))?;
        }
        std::fs::remove_dir(from)
    } else {
        std::fs::copy(from, to)?;
        std::fs::remove_file(from)
    }
}

/// How a mod stands in the window now, for `files()` and `changes()`.
#[derive(Debug, Clone, Default)]
pub struct ModState {
    /// Mounted and drawn at least once.
    pub loaded: bool,
    pub loads: u64,
    pub error: Option<String>,
}

/// What `files()` hands mods: every mod, theme and layout, yours and
/// shipped, with whether yours is over a shipped one and any error; and
/// the keys and settings files.
pub fn files(
    home: &AppHome,
    mods: &dyn Fn(&str) -> Option<ModState>,
    checks: &BTreeMap<String, Value>,
    keys: &[(String, String, Value)],
    errors: (Option<&str>, Option<&str>),
) -> Value {
    let mods: Vec<Value> = home
        .mods()
        .into_iter()
        .map(|e| {
            let state = mods(&e.name);
            json!({
                "name": e.name,
                "origin": e.origin,
                "overrides": e.overrides,
                "path": rel(home, &e.path),
                "error": state.as_ref().and_then(|s| s.error.clone()).or(e.error),
                "loaded": state.as_ref().is_some_and(|s| s.loaded),
                "loads": state.as_ref().map_or(0, |s| s.loads),
                "check": checks.get(&e.name),
            })
        })
        .collect();
    let layouts: Vec<Value> = home
        .layouts()
        .into_iter()
        .map(|e| {
            let parsed = std::fs::read_to_string(&e.path)
                .ok()
                .and_then(|t| serde_json::from_str::<Value>(&t).ok());
            json!({
                "name": e.name,
                "origin": e.origin,
                "overrides": e.overrides,
                "path": rel(home, &e.path),
                "error": e.error,
                "about": parsed.as_ref().and_then(|v| v.get("about")).cloned(),
                "root": parsed.as_ref().and_then(|v| v.get("root")).cloned(),
            })
        })
        .collect();
    json!({
        "home": home.root.display().to_string(),
        "mods": mods,
        "layouts": layouts,
        "themes": themes(home),
        "keys": {
            "mine": home.root.join("keys.json").is_file(),
            "error": errors.0,
            "bindings": keys.iter().map(|(k, c, a)| json!({"keys": k, "command": c, "args": a})).collect::<Vec<_>>(),
        },
        "settings": {
            "mine": home.root.join("settings.json").is_file(),
            "error": errors.1,
        },
    })
}

/// Every theme: the shipped ones, then the person's, each with the colours
/// a picker shows and why it does not load, if it does not.
fn themes(home: &AppHome) -> Vec<Value> {
    let mine: Vec<String> = {
        let mut v: Vec<String> = std::fs::read_dir(home.root.join("themes"))
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| {
                let f = e.file_name().to_string_lossy().into_owned();
                f.strip_suffix(".json")
                    .filter(|n| valid_name(n))
                    .map(str::to_owned)
            })
            .collect();
        v.sort();
        v
    };
    let names = app_core::theme::SHIPPED
        .iter()
        .map(|s| (*s).to_owned())
        .chain(
            mine.iter()
                .filter(|n| !app_core::theme::SHIPPED.contains(&n.as_str()))
                .cloned(),
        );
    let personal = |name: &str| match home.theme_file(name) {
        Some(path) if path.is_file() => std::fs::read_to_string(&path)
            .map_err(|e| e.to_string())
            .and_then(|t| serde_json::from_str(&t).map_err(|e| format!("not JSON: {e}"))),
        Some(_) => Ok(json!({})),
        None => Err(format!("`{name}` is not a theme name")),
    };
    names
        .map(|name| {
            let shipped = app_core::theme::SHIPPED.contains(&name.as_str());
            let is_mine = mine.contains(&name);
            let built = Theme::resolve(&json!(name), &personal);
            let swatch = built.as_ref().ok().map(|t| {
                let pick = |k: &str| json!(t.token(k));
                json!({
                    "base": pick("base"), "panel": pick("panel"), "raised": pick("raised"),
                    "text": pick("text"), "muted": pick("muted"), "accent": pick("accent"),
                    "hairline": pick("hairline"), "signal": pick("signal"), "working": pick("working"),
                    "done": pick("done"), "failure": pick("failure"),
                })
            });
            json!({
                "name": name,
                "origin": if is_mine { Origin::Personal } else { Origin::Shipped },
                "overrides": shipped && is_mine,
                "path": if is_mine { json!(format!("themes/{name}.json")) } else { json!(format!("shipped/themes/{name}.json")) },
                "appearance": built.as_ref().ok().map(|t| t.appearance.clone()),
                "swatch": swatch,
                "error": built.err(),
            })
        })
        .collect()
}

fn rel(home: &AppHome, path: &Path) -> String {
    path.strip_prefix(&home.root)
        .unwrap_or(path)
        .display()
        .to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn home() -> (tempfile::TempDir, AppHome) {
        let dir = tempfile::tempdir().unwrap();
        let home = AppHome::new(dir.path());
        std::fs::create_dir_all(home.shipped().join("mods/board")).unwrap();
        std::fs::write(home.shipped().join("mods/board/main.js"), "shipped").unwrap();
        (dir, home)
    }

    fn write(home: &AppHome, rel: &str, text: &str) {
        let p = home.root.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, text).unwrap();
    }

    #[test]
    fn the_first_look_learns_and_later_ones_log_by_what_changed() {
        let (_d, home) = home();
        write(&home, "themes/dark.json", "{}");
        let mut live = Live::default();
        assert!(!live.scan(&home), "the first look logs nothing");
        write(&home, "mods/board/main.js", "mine");
        write(&home, "mods/board/ui.js", "ui");
        write(&home, "themes/dark.json", r#"{"tokens": {}}"#);
        assert!(live.scan(&home));
        let words: Vec<(Kind, String, usize)> = live
            .log
            .iter()
            .map(|c| (c.kind, c.name.clone(), c.files.len()))
            .collect();
        assert_eq!(
            words,
            [
                (Kind::Mod, "board".into(), 2),
                (Kind::Theme, "dark".into(), 1)
            ]
        );
        assert!(!live.scan(&home), "nothing new, nothing logged");
        // A file saved again with the same text is not a change.
        write(&home, "themes/dark.json", r#"{"tokens": {}}"#);
        live.scan(&home);
        assert_eq!(live.log.len(), 2);
    }

    #[test]
    fn undo_puts_the_text_back_and_removes_what_was_added() {
        let (_d, home) = home();
        write(&home, "themes/dark.json", "before");
        let mut live = Live::default();
        live.scan(&home);
        write(&home, "themes/dark.json", "after");
        write(&home, "mods/mine/main.js", "new");
        live.scan(&home);
        let theme = live.log.iter().find(|c| c.kind == Kind::Theme).unwrap().n;
        let added = live.log.iter().find(|c| c.kind == Kind::Mod).unwrap().n;
        live.undo(&home, theme).unwrap();
        live.undo(&home, added).unwrap();
        assert_eq!(
            std::fs::read_to_string(home.root.join("themes/dark.json")).unwrap(),
            "before"
        );
        assert!(
            !home.root.join("mods/mine").exists(),
            "the empty folder goes too"
        );
        assert!(live.undo(&home, theme).is_err(), "undone once");
        let last = live.log.last().unwrap();
        assert_eq!(last.by.as_deref(), Some(&*format!("Undo of {added}")));
    }

    #[test]
    fn revert_moves_yours_aside_and_undo_brings_it_back() {
        let (_d, home) = home();
        write(&home, "mods/board/main.js", "mine");
        write(&home, "mods/board.error", "Load failed");
        let mut live = Live::default();
        live.scan(&home);
        let said = live.revert(&home, Kind::Mod, "board").unwrap();
        assert_eq!(said, "The shipped mod board is back");
        assert!(!home.root.join("mods/board").exists());
        assert!(!home.root.join("mods/board.error").exists());
        let kept = std::fs::read_dir(home.state().join("reverted"))
            .unwrap()
            .count();
        assert_eq!(kept, 1, "a copy is kept");
        let n = live.log.last().unwrap().n;
        assert_eq!(
            live.log.last().unwrap().by.as_deref(),
            Some("Back to shipped")
        );
        live.undo(&home, n).unwrap();
        assert_eq!(
            std::fs::read_to_string(home.root.join("mods/board/main.js")).unwrap(),
            "mine"
        );
        assert!(live.revert(&home, Kind::Layout, "../x").is_err());
        assert!(live.revert(&home, Kind::Layout, "nope").is_err());
    }

    #[test]
    fn files_say_whose_each_is_and_why_a_theme_does_not_load() {
        let (_d, home) = home();
        write(&home, "mods/board/main.js", "mine");
        write(
            &home,
            "themes/dusk.json",
            r#"{"base": "dark", "tokens": {"accent": "red"}}"#,
        );
        let v = files(&home, &|_| None, &BTreeMap::new(), &[], (None, None));
        assert_eq!(v["mods"][0]["name"], "board");
        assert_eq!(v["mods"][0]["overrides"], true);
        let names: Vec<&str> = v["themes"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["name"].as_str().unwrap())
            .collect();
        assert_eq!(names, ["dark", "light", "dusk"]);
        assert!(v["themes"][2]["error"].as_str().unwrap().contains("accent"));
        assert_eq!(v["themes"][0]["swatch"]["base"].as_str().unwrap().len(), 7);
    }
}
