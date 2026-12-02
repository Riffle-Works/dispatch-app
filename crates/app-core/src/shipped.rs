//! Shipped files: written into `shipped/` on every start, replacing what an
//! older version wrote, and never into the person's own folders.
//!
//! A person who edits a shipped file in place (instead of copying it out
//! first) does not lose the edit: the app keeps a manifest of what it wrote,
//! and on the next start moves an edited mod, layout or theme into the person's
//! folders, under its own name if that is free, so it keeps replacing the
//! shipped one. Only then is the fresh shipped copy written.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use std::fmt::Write as _;

use sha2::{Digest, Sha256};

use crate::home::AppHome;

include!(concat!(env!("OUT_DIR"), "/shipped.rs"));

/// The guide is written at the top of the app folder, not under `shipped/`.
pub const GUIDE: &str = "AGENTS.md";

/// The manifest of what the app last wrote under `shipped/`.
const MANIFEST: &str = ".manifest.json";

/// A shipped file's bytes by its path (`mods/board/main.js`).
pub fn file(path: &str) -> Option<&'static [u8]> {
    SHIPPED.iter().find(|(p, _)| *p == path).map(|(_, b)| *b)
}

/// What one start did to the app folder.
#[derive(Debug, Clone, Default, PartialEq, Eq, serde::Serialize)]
pub struct Report {
    /// Shipped files written because they were missing or out of date.
    pub written: usize,
    /// Edited shipped mods or layouts moved into the person's folders: (from, to).
    pub kept: Vec<(PathBuf, PathBuf)>,
}

/// Writes the shipped files, the guide and the person's empty starting files,
/// keeping any edit made to a shipped file first.
pub fn install(home: &AppHome) -> std::io::Result<Report> {
    let shipped = home.shipped();
    std::fs::create_dir_all(&shipped)?;
    for dir in ["mods", "layouts", "themes", "state"] {
        std::fs::create_dir_all(home.root.join(dir))?;
    }
    let manifest: BTreeMap<String, String> = std::fs::read(shipped.join(MANIFEST))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();

    let mut report = Report::default();
    for unit in edited_units(&shipped, &manifest) {
        let from = shipped.join(&unit);
        let to = free_name(&home.root, &unit);
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::rename(&from, &to)?;
        std::fs::write(
            AppHome::error_file(&to).with_extension("kept"),
            format!(
                "You edited the shipped copy at {}. The app replaces shipped files on update, so your \
                 edit was moved here, where it is yours and is never overwritten.\n",
                from.display()
            ),
        )?;
        report.kept.push((from, to));
    }

    let mut wrote = BTreeMap::new();
    for (path, bytes) in SHIPPED.iter().filter(|(p, _)| *p != GUIDE) {
        let dest = shipped.join(path);
        if write_if_changed(&dest, bytes)? {
            report.written += 1;
        }
        wrote.insert((*path).to_owned(), hash(bytes));
    }
    // Files an older version shipped and this one does not.
    for path in manifest.keys().filter(|p| !wrote.contains_key(*p)) {
        std::fs::remove_file(shipped.join(path)).ok();
    }
    std::fs::write(shipped.join(MANIFEST), serde_json::to_vec_pretty(&wrote)?)?;

    if let Some(guide) = file(GUIDE) {
        write_if_changed(&home.guide(), guide)?;
    }
    for (name, note) in [
        (
            "keys.json",
            "Your keys, laid over shipped/keys.json: \"cmd-k\": \"command\", or null to unbind.",
        ),
        (
            "settings.json",
            "Your settings, laid over shipped/settings.json, key by key.",
        ),
    ] {
        let p = home.root.join(name);
        if !p.exists() {
            std::fs::write(&p, format!("{{\n  \"//\": {note:?}\n}}\n"))?;
        }
    }
    Ok(report)
}

/// The mods and layouts under `shipped/` whose files differ from what the
/// manifest says was written, or that hold files the app never wrote.
fn edited_units(shipped: &Path, manifest: &BTreeMap<String, String>) -> BTreeSet<String> {
    let mut on_disk = Vec::new();
    walk(shipped, shipped, &mut on_disk);
    let mut units = BTreeSet::new();
    for rel in on_disk {
        // The manifest, and the notes the app itself writes beside a mod.
        let note = Path::new(&rel)
            .extension()
            .is_some_and(|e| e == "error" || e == "kept");
        if rel == MANIFEST || note {
            continue;
        }
        let changed = match manifest.get(&rel) {
            Some(h) => {
                std::fs::read(shipped.join(&rel))
                    .map(|b| hash(&b))
                    .ok()
                    .as_ref()
                    != Some(h)
            }
            // A file the app did not write. With no manifest at all, nothing can be told apart.
            None => !manifest.is_empty(),
        };
        if changed && let Some(unit) = unit_of(&rel) {
            units.insert(unit);
        }
    }
    units
}

/// The unit moved together: a mod's folder, or a layout or theme file.
fn unit_of(rel: &str) -> Option<String> {
    let mut parts = rel.split('/');
    match (parts.next(), parts.next()) {
        (Some("mods"), Some(name)) => Some(format!("mods/{name}")),
        (Some("layouts"), Some(file)) => Some(format!("layouts/{file}")),
        (Some("themes"), Some(file)) => Some(format!("themes/{file}")),
        _ => None,
    }
}

/// The person's path for a unit: its own name if free, else `-edited`, `-edited-2`…
fn free_name(root: &Path, unit: &str) -> PathBuf {
    let first = root.join(unit);
    if !first.exists() {
        return first;
    }
    let (stem, ext) = unit
        .strip_suffix(".json")
        .map_or((unit, ""), |s| (s, ".json"));
    (1..=10_000)
        .map(|n| {
            let suffix = if n == 1 {
                "-edited".to_owned()
            } else {
                format!("-edited-{n}")
            };
            root.join(format!("{stem}{suffix}{ext}"))
        })
        .find(|p| !p.exists())
        .unwrap_or_else(|| root.join(format!("{stem}-edited-{}{ext}", std::process::id())))
}

fn walk(root: &Path, dir: &Path, out: &mut Vec<String>) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let p = e.path();
        if p.is_dir() {
            walk(root, &p, out);
        } else if let Ok(rel) = p.strip_prefix(root) {
            out.push(rel.to_string_lossy().replace('\\', "/"));
        }
    }
}

fn write_if_changed(dest: &Path, bytes: &[u8]) -> std::io::Result<bool> {
    if std::fs::read(dest).ok().as_deref() == Some(bytes) {
        return Ok(false);
    }
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(dest, bytes)?;
    Ok(true)
}

fn hash(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .fold(String::new(), |mut s, b| {
            write!(s, "{b:02x}").expect("write to a String");
            s
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn home() -> (tempfile::TempDir, AppHome) {
        let dir = tempfile::tempdir().unwrap();
        let home = AppHome::new(dir.path());
        (dir, home)
    }

    fn a_shipped_mod() -> &'static str {
        SHIPPED
            .iter()
            .map(|(p, _)| *p)
            .find(|p| p.starts_with("mods/"))
            .expect("a shipped mod")
    }

    #[test]
    fn a_first_start_writes_everything_and_a_second_nothing() {
        let (_d, home) = home();
        let first = install(&home).unwrap();
        assert_eq!(first.written, SHIPPED.len() - 1);
        assert!(home.guide().is_file());
        assert!(home.root.join("keys.json").is_file() && home.root.join("settings.json").is_file());
        let second = install(&home).unwrap();
        assert_eq!(second, Report::default());
    }

    #[test]
    fn an_update_never_overwrites_a_persons_copy() {
        let (_d, home) = home();
        install(&home).unwrap();
        // A copy made the documented way, and the person's own settings.
        let path = a_shipped_mod();
        let mine = home.root.join(path);
        std::fs::create_dir_all(mine.parent().unwrap()).unwrap();
        std::fs::write(&mine, "// mine\n").unwrap();
        std::fs::write(home.root.join("settings.json"), "{\"zoom\": 2}").unwrap();
        // An update: an older version wrote different shipped bytes.
        std::fs::write(
            home.shipped().join(path),
            "// what an older version shipped\n",
        )
        .unwrap();
        std::fs::write(home.shipped().join(MANIFEST), {
            let mut m: BTreeMap<String, String> =
                serde_json::from_slice(&std::fs::read(home.shipped().join(MANIFEST)).unwrap())
                    .unwrap();
            m.insert(path.into(), hash(b"// what an older version shipped\n"));
            serde_json::to_vec(&m).unwrap()
        })
        .unwrap();
        let report = install(&home).unwrap();
        assert_eq!(report.kept, []);
        assert_eq!(std::fs::read_to_string(&mine).unwrap(), "// mine\n");
        assert_eq!(
            std::fs::read_to_string(home.root.join("settings.json")).unwrap(),
            "{\"zoom\": 2}"
        );
        assert_eq!(
            std::fs::read(home.shipped().join(path)).unwrap(),
            file(path).unwrap()
        );
    }

    #[test]
    fn an_edit_to_a_shipped_file_moves_to_a_personal_copy() {
        let (_d, home) = home();
        install(&home).unwrap();
        let path = a_shipped_mod();
        let unit = unit_of(path).unwrap();
        std::fs::write(home.shipped().join(path), "// edited in place\n").unwrap();
        let report = install(&home).unwrap();
        assert_eq!(
            report.kept,
            [(home.shipped().join(&unit), home.root.join(&unit))]
        );
        assert_eq!(
            std::fs::read_to_string(home.root.join(path)).unwrap(),
            "// edited in place\n"
        );
        assert_eq!(
            std::fs::read(home.shipped().join(path)).unwrap(),
            file(path).unwrap()
        );
        assert!(home.root.join(format!("{unit}.kept")).is_file());

        // Edited again while a personal copy of that name exists: it goes beside it.
        std::fs::write(home.shipped().join(path), "// edited again\n").unwrap();
        let report = install(&home).unwrap();
        assert_eq!(report.kept[0].1, home.root.join(format!("{unit}-edited")));
        assert_eq!(
            std::fs::read_to_string(home.root.join(path)).unwrap(),
            "// edited in place\n"
        );
    }

    #[test]
    fn the_apps_own_error_notes_are_not_edits() {
        let (_d, home) = home();
        install(&home).unwrap();
        let unit = unit_of(a_shipped_mod()).unwrap();
        std::fs::write(home.shipped().join(format!("{unit}.error")), "Load failed").unwrap();
        assert_eq!(install(&home).unwrap().kept, []);
    }

    #[test]
    fn a_file_added_inside_a_shipped_mod_counts_as_an_edit() {
        let (_d, home) = home();
        install(&home).unwrap();
        let unit = unit_of(a_shipped_mod()).unwrap();
        std::fs::write(
            home.shipped().join(&unit).join("extra.js"),
            "export const x = 1;\n",
        )
        .unwrap();
        let report = install(&home).unwrap();
        assert_eq!(report.kept.len(), 1);
        assert!(home.root.join(&unit).join("extra.js").is_file());
    }
}
