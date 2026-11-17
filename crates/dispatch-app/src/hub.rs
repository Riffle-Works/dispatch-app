//! The mod hub: the list of panels, themes and layouts other people made,
//! which dispatch.foo publishes after review, and installing one pinned to
//! the exact commit it was reviewed at. The command line (`dispatch-app hub`)
//! and the window's Hub panel both go through here, so an agent installs the
//! same way a person does.
//!
//! Every download is the commit's tarball from GitHub over https, read into a
//! cache under the app folder. Only small text, JSON, SVG and PNG files are
//! kept; links, other files and anything over the size limits are refused.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;

use app_core::AppHome;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// The reviewed list, as dispatch.foo publishes it.
pub const INDEX_URL: &str = "https://dispatch.foo/hub/index.json";
/// Where a commit's tarball comes from: `<base>/<owner>/<name>/tar.gz/<commit>`.
const CODELOAD: &str = "https://codeload.github.com";
/// Limits on what one mod may hold.
const MOST_FILES: usize = 200;
const MOST_BYTES: u64 = 2 * 1024 * 1024;
/// The largest file shown as text in a preview.
const MOST_TEXT: u64 = 256 * 1024;
/// File kinds a mod may carry.
const KINDS: &[&str] = &["js", "json", "md", "txt", "svg", "png", "css"];

/// What a hub entry is, and so where it installs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Panel,
    Theme,
    Layout,
}

/// One mod in the list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Entry {
    pub id: String,
    pub name: String,
    pub kind: Kind,
    pub summary: String,
    pub author: String,
    pub repo: String,
    pub commit: String,
    pub path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub added: Option<String>,
}

/// One file of a mod, with its words when it is text and small enough.
#[derive(Debug, Clone, Serialize)]
pub struct File {
    pub path: String,
    pub size: u64,
    pub text: Option<String>,
}

/// Whether `s` is a short lowercase name: letters, digits and dashes.
fn valid_id(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 40
        && s.bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

/// The reasons an entry is refused before anything is downloaded.
pub fn check(e: &Entry) -> Result<(), String> {
    if !valid_id(&e.id) {
        return Err(format!("`{}` is not a hub id", e.id));
    }
    let repo_ok = e.repo.split_once('/').is_some_and(|(o, n)| {
        let part = |p: &str| {
            !p.is_empty()
                && p.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
                && p != "."
                && p != ".."
        };
        part(o) && part(n)
    });
    if !repo_ok {
        return Err(format!("`{}` is not a GitHub owner/name", e.repo));
    }
    if e.commit.len() != 40 || !e.commit.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(format!(
            "{}: the commit must be a full 40-character hash",
            e.id
        ));
    }
    let path = Path::new(&e.path);
    if e.path.is_empty() || !path.components().all(|c| matches!(c, Component::Normal(_))) {
        return Err(format!(
            "{}: `{}` is not a path inside the repository",
            e.id, e.path
        ));
    }
    let json = Path::new(&e.path).extension().is_some_and(|x| x == "json");
    if (e.kind == Kind::Panel) == json {
        return Err(format!(
            "{}: a panel is a folder, a theme or layout one .json file",
            e.id
        ));
    }
    Ok(())
}

/// Runs `curl` for `url` and returns the body. Only https, unless a test
/// points the hub at local files.
fn fetch(url: &str) -> Result<Vec<u8>, String> {
    let local = url.starts_with("file://")
        && (std::env::var_os("DISPATCH_HUB_URL").is_some()
            || std::env::var_os("DISPATCH_HUB_CODELOAD").is_some());
    let out = Command::new("curl")
        .args(["-fsSL", "--max-time", "60", "--max-filesize", "20000000"])
        .args(["--proto", if local { "=https,file" } else { "=https" }])
        .arg(url)
        .output()
        .map_err(|e| format!("could not run curl: {e}"))?;
    if !out.status.success() {
        return Err(format!(
            "could not download {url}: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ));
    }
    Ok(out.stdout)
}

/// The reviewed list. Entries that do not pass `check` are left out.
pub fn index() -> Result<Vec<Entry>, String> {
    let url = std::env::var("DISPATCH_HUB_URL").unwrap_or_else(|_| INDEX_URL.into());
    let body: Value = serde_json::from_slice(&fetch(&url)?)
        .map_err(|e| format!("the hub list is not JSON: {e}"))?;
    if body["version"] != 1 {
        return Err("this hub list is a newer version; update Dispatch".into());
    }
    let mods = body["mods"].as_array().cloned().unwrap_or_default();
    Ok(mods
        .into_iter()
        .filter_map(|m| serde_json::from_value::<Entry>(m).ok())
        .filter(|e| check(e).is_ok())
        .collect())
}

/// The entry with `id` in the list.
pub fn find(id: &str) -> Result<Entry, String> {
    index()?
        .into_iter()
        .find(|e| e.id == id)
        .ok_or_else(|| format!("no mod `{id}` in the hub; `dispatch-app hub list` lists them"))
}

/// Where a fetched entry's files are kept: one folder per id and commit.
fn cached(home: &AppHome, e: &Entry) -> PathBuf {
    home.state()
        .join("hub")
        .join(format!("{}-{}", e.id, e.commit))
}

/// Downloads the entry's commit once and keeps only its own files, checked.
/// Returns the folder (panel) or file (theme, layout) holding them.
pub fn fetch_entry(home: &AppHome, e: &Entry) -> Result<PathBuf, String> {
    check(e)?;
    let dir = cached(home, e);
    let payload = dir.join("payload");
    let target = if e.kind == Kind::Panel {
        payload.clone()
    } else {
        payload.join(file_name(e))
    };
    if target.exists() {
        return Ok(target);
    }
    let work = home.state().join("hub").join(format!(
        "tmp-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_or(0, |d| d.as_nanos())
    ));
    let result = (|| {
        fs::create_dir_all(&work).map_err(|e| e.to_string())?;
        let base = std::env::var("DISPATCH_HUB_CODELOAD").unwrap_or_else(|_| CODELOAD.into());
        let tarball = work.join("mod.tar.gz");
        let bytes = fetch(&format!("{base}/{}/tar.gz/{}", e.repo, e.commit))?;
        fs::write(&tarball, bytes).map_err(|e| e.to_string())?;
        let unpacked = work.join("x");
        fs::create_dir_all(&unpacked).map_err(|e| e.to_string())?;
        let ok = Command::new("tar")
            .arg("-xzf")
            .arg(&tarball)
            .arg("-C")
            .arg(&unpacked)
            .status()
            .map_err(|e| format!("could not run tar: {e}"))?
            .success();
        if !ok {
            return Err("the download is not a readable archive".to_owned());
        }
        // GitHub wraps the tree in one `<name>-<commit>/` folder.
        let top = fs::read_dir(&unpacked)
            .map_err(|e| e.to_string())?
            .filter_map(Result::ok)
            .map(|d| d.path())
            .find(|p| p.is_dir())
            .ok_or("the archive is empty")?;
        let src = top.join(&e.path);
        let meta = fs::symlink_metadata(&src)
            .map_err(|_| format!("`{}` is not in {} at {}", e.path, e.repo, short(&e.commit)))?;
        let staged = dir.join("payload.tmp");
        let _ = fs::remove_dir_all(&staged);
        fs::create_dir_all(&staged).map_err(|e| e.to_string())?;
        let mut budget = (0usize, 0u64);
        if e.kind == Kind::Panel {
            if !meta.is_dir() {
                return Err(format!("`{}` is not a folder", e.path));
            }
            copy_checked(&src, &staged, &mut budget)?;
            if !staged.join("main.js").is_file() {
                return Err(format!("`{}` has no main.js", e.path));
            }
        } else {
            if !meta.is_file() {
                return Err(format!("`{}` is not a file", e.path));
            }
            take_file(&src, &staged.join(file_name(e)), "", &mut budget)?;
            let text = fs::read_to_string(staged.join(file_name(e))).map_err(|e| e.to_string())?;
            serde_json::from_str::<Value>(&text)
                .map_err(|err| format!("`{}` is not JSON: {err}", e.path))?;
        }
        let _ = fs::remove_dir_all(&payload);
        fs::rename(&staged, &payload).map_err(|e| e.to_string())?;
        Ok(())
    })();
    let _ = fs::remove_dir_all(&work);
    result.map(|()| target)
}

/// Copies a folder's files, refusing links, other kinds and anything over
/// the limits. `budget` counts files and bytes so far.
fn copy_checked(from: &Path, to: &Path, budget: &mut (usize, u64)) -> Result<(), String> {
    let mut entries: Vec<_> = fs::read_dir(from)
        .map_err(|e| e.to_string())?
        .filter_map(Result::ok)
        .collect();
    entries.sort_by_key(fs::DirEntry::file_name);
    for d in entries {
        let name = d.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') {
            continue;
        }
        let meta = fs::symlink_metadata(d.path()).map_err(|e| e.to_string())?;
        if meta.file_type().is_symlink() {
            return Err(format!("`{name}` is a link; a mod holds plain files only"));
        }
        if meta.is_dir() {
            fs::create_dir_all(to.join(&name)).map_err(|e| e.to_string())?;
            copy_checked(&d.path(), &to.join(&name), budget)?;
        } else {
            take_file(&d.path(), &to.join(&name), &name, budget)?;
        }
    }
    Ok(())
}

/// Copies one file after checking its kind and the limits.
fn take_file(from: &Path, to: &Path, name: &str, budget: &mut (usize, u64)) -> Result<(), String> {
    let ext = from
        .extension()
        .and_then(|x| x.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !KINDS.contains(&ext.as_str()) {
        let shown = if name.is_empty() {
            from.display().to_string()
        } else {
            name.to_owned()
        };
        return Err(format!(
            "`{shown}` is not a kind of file a mod may hold ({})",
            KINDS.join(", ")
        ));
    }
    let size = fs::metadata(from).map_err(|e| e.to_string())?.len();
    budget.0 += 1;
    budget.1 += size;
    if budget.0 > MOST_FILES || budget.1 > MOST_BYTES {
        return Err(format!(
            "the mod is larger than {MOST_FILES} files or {} MB",
            MOST_BYTES / (1024 * 1024)
        ));
    }
    fs::copy(from, to).map_err(|e| e.to_string())?;
    Ok(())
}

/// The file name a theme or layout installs as.
fn file_name(e: &Entry) -> String {
    format!("{}.json", e.id)
}

fn short(commit: &str) -> &str {
    &commit[..commit.len().min(7)]
}

/// Every file of a fetched entry, in order, with its text when it is small.
pub fn files(target: &Path) -> Vec<File> {
    let mut out = Vec::new();
    let root = if target.is_dir() {
        target.to_path_buf()
    } else {
        target.parent().unwrap_or(target).to_path_buf()
    };
    collect(&root, target, &mut out);
    out
}

fn collect(root: &Path, at: &Path, out: &mut Vec<File>) {
    if at.is_file() {
        let size = fs::metadata(at).map_or(0, |m| m.len());
        let text = (size <= MOST_TEXT && at.extension().is_none_or(|x| x != "png"))
            .then(|| fs::read_to_string(at).ok())
            .flatten();
        let path = at.strip_prefix(root).unwrap_or(at).display().to_string();
        out.push(File { path, size, text });
        return;
    }
    let mut kids: Vec<_> = fs::read_dir(at)
        .map(|r| r.filter_map(Result::ok).map(|d| d.path()).collect())
        .unwrap_or_default();
    kids.sort();
    for k in kids {
        collect(root, &k, out);
    }
}

/// The record of what the hub installed, by id.
fn ledger_path(home: &AppHome) -> PathBuf {
    home.root.join("hub-installed.json")
}

/// What the hub installed here: id to its entry.
pub fn installed(home: &AppHome) -> BTreeMap<String, Entry> {
    fs::read_to_string(ledger_path(home))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

fn save_ledger(home: &AppHome, ledger: &BTreeMap<String, Entry>) -> Result<(), String> {
    let text = serde_json::to_string_pretty(ledger).map_err(|e| e.to_string())?;
    fs::write(ledger_path(home), text + "\n").map_err(|e| e.to_string())
}

/// Where an entry lives once installed.
pub fn place(home: &AppHome, e: &Entry) -> PathBuf {
    match e.kind {
        Kind::Panel => home.root.join("mods").join(&e.id),
        Kind::Theme => home.root.join("themes").join(file_name(e)),
        Kind::Layout => home.root.join("layouts").join(file_name(e)),
    }
}

/// Installs an entry at its pinned commit. Something of the same name that
/// the hub did not put there is never replaced.
pub fn install(home: &AppHome, e: &Entry) -> Result<PathBuf, String> {
    let source = fetch_entry(home, e)?;
    let dest = place(home, e);
    let mut ledger = installed(home);
    if dest.exists() && !ledger.contains_key(&e.id) {
        return Err(format!(
            "{} already exists and is yours, not the hub's; rename or remove it first",
            dest.display()
        ));
    }
    let parent = dest.parent().ok_or("no folder to install into")?;
    fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    let staged = parent.join(format!(".{}.installing", e.id));
    let _ = fs::remove_dir_all(&staged);
    let _ = fs::remove_file(&staged);
    if e.kind == Kind::Panel {
        fs::create_dir_all(&staged).map_err(|e| e.to_string())?;
        let mut budget = (0, 0);
        copy_checked(&source, &staged, &mut budget)?;
        let _ = fs::remove_dir_all(&dest);
    } else {
        fs::copy(&source, &staged).map_err(|e| e.to_string())?;
        let _ = fs::remove_file(&dest);
    }
    fs::rename(&staged, &dest).map_err(|e| e.to_string())?;
    ledger.insert(e.id.clone(), e.clone());
    save_ledger(home, &ledger)?;
    Ok(dest)
}

/// Removes something the hub installed. Anything else is left alone.
pub fn remove(home: &AppHome, id: &str) -> Result<PathBuf, String> {
    let mut ledger = installed(home);
    let e = ledger
        .remove(id)
        .ok_or_else(|| format!("the hub did not install `{id}` here"))?;
    let dest = place(home, &e);
    if dest.is_dir() {
        fs::remove_dir_all(&dest).map_err(|e| e.to_string())?;
    } else if dest.exists() {
        fs::remove_file(&dest).map_err(|e| e.to_string())?;
    }
    save_ledger(home, &ledger)?;
    Ok(dest)
}

/// The list with what is installed here marked, for `hub list` and the panel.
pub fn listing(home: &AppHome, list: &[Entry]) -> Value {
    let ledger = installed(home);
    Value::Array(
        list.iter()
            .map(|e| {
                let mut v = json!(e);
                v["installed"] = json!(ledger.get(&e.id).map(|i| i.commit.clone()));
                v
            })
            .collect(),
    )
}

/// What the window's Hub panel asks for, run off the main thread. Each
/// answers with the fields of the panel's state it changes.
#[derive(Debug, Clone)]
pub enum Job {
    Refresh,
    Preview(String),
    Install(String),
    Remove(String),
}

impl Job {
    /// The words the panel shows while it runs.
    pub fn words(&self) -> String {
        match self {
            Job::Refresh => "Reading the hub".into(),
            Job::Preview(id) => format!("Downloading {id}"),
            Job::Install(id) => format!("Installing {id}"),
            Job::Remove(id) => format!("Removing {id}"),
        }
    }

    pub fn run(self, home: &AppHome) -> Result<Value, String> {
        match self {
            Job::Refresh => Ok(json!({ "list": listing(home, &index()?), "preview": null })),
            Job::Preview(id) => {
                let e = find(&id)?;
                let target = fetch_entry(home, &e)?;
                Ok(json!({ "preview": { "entry": e, "files": files(&target),
                    "place": place(home, &e).display().to_string() } }))
            }
            Job::Install(id) => {
                let e = find(&id)?;
                install(home, &e)?;
                Ok(json!({ "preview": null, "list": listing(home, &index()?),
                    "done": format!("Installed {}", e.name) }))
            }
            Job::Remove(id) => {
                remove(home, &id)?;
                Ok(json!({ "list": listing(home, &index()?), "done": format!("Removed {id}") }))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(kind: Kind, path: &str) -> Entry {
        Entry {
            id: "warm-dark".into(),
            name: "Warm dark".into(),
            kind,
            summary: "s".into(),
            author: "a".into(),
            repo: "wsoule/dispatch".into(),
            commit: "a".repeat(40),
            path: path.into(),
            added: None,
        }
    }

    #[test]
    fn entries_that_could_leave_the_folder_or_float_are_refused() {
        assert!(check(&entry(Kind::Theme, "hub/warm.json")).is_ok());
        assert!(check(&entry(Kind::Panel, "hub/today")).is_ok());
        for (kind, path) in [
            (Kind::Theme, "../etc/x.json"),
            (Kind::Theme, "/abs.json"),
            (Kind::Theme, "hub/today"),
            (Kind::Panel, "hub/x.json"),
            (Kind::Panel, ""),
        ] {
            assert!(check(&entry(kind, path)).is_err(), "{path}");
        }
        let mut e = entry(Kind::Theme, "a.json");
        e.commit = "main".into();
        assert!(check(&e).is_err(), "a branch is not a pin");
        e = entry(Kind::Theme, "a.json");
        e.repo = "../x".into();
        assert!(check(&e).is_err());
        e = entry(Kind::Theme, "a.json");
        e.id = "Bad/Id".into();
        assert!(check(&e).is_err());
    }
}
