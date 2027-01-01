//! What setup's import step (`web/src/onboarding/Import.tsx`) can bring in,
//! read from disk and never written: the git repositories the person works
//! in (under the usual code folders, and the ones Claude Code was used in),
//! Claude Code's and Codex's settings and MCP servers, and the projects of
//! any older Dispatch home. The Overseer is handed this to propose from.

use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::UNIX_EPOCH;

use serde::Serialize;
use serde_json::Value;

/// Folders people keep code in, under the home folder.
const ROOTS: &[&str] = &[
    "Sites", "Code", "code", "Projects", "projects", "src", "Developer", "dev", "repos", "work", "GitHub",
    "Documents/GitHub", "Documents/Code",
];
/// At most this many repositories are offered, newest first.
const MOST: usize = 80;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Repo {
    pub path: String,
    pub name: String,
    /// Where it was found: `folder` (a code folder), `claude` (Claude Code
    /// was used there), `home` (an older Dispatch home has it).
    pub sources: Vec<&'static str>,
    /// When it was last worked in, as far as the disk says (ms).
    pub active_ms: u64,
    /// It has a board from today's Dispatch (`.dispatch/`), which
    /// `project.import` copies.
    pub board: bool,
    /// It sits in a folder macOS guards (Documents, Desktop, Downloads,
    /// iCloud Drive): agents there need Full Disk Access.
    pub guarded: bool,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Agent {
    pub found: bool,
    pub model: Option<String>,
    /// MCP servers by name, for every project (`user`) or one.
    pub mcp: Vec<Mcp>,
    /// Allowed-tool rules in its settings.
    pub rules: usize,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Mcp {
    pub name: String,
    pub scope: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Home {
    pub path: String,
    pub projects: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Scan {
    pub repos: Vec<Repo>,
    pub claude: Agent,
    pub codex: Agent,
    pub homes: Vec<Home>,
}

/// Reads it all for this user, leaving out the core home in use. Blocks:
/// folders are listed two levels deep at most. No Tauri here, so the dev
/// bridge compiles this same file.
pub fn scan_here() -> Result<Scan, String> {
    let home = std::env::home_dir().ok_or("no home folder")?;
    let current = core_client::CorePaths::from_env().dir.parent().map(Path::to_path_buf);
    Ok(scan(&home, current.as_deref()))
}

pub fn scan(home: &Path, current_core: Option<&Path>) -> Scan {
    let mut found: BTreeMap<FolderId, Repo> = BTreeMap::new();
    let mut add = |dir: &Path, source: &'static str, active: Option<u64>| {
        let Some(root) = repo_root(dir) else { return };
        // Claude Code writes Windows paths with `/`; put together again from
        // its parts, a path has the system's own.
        let root: PathBuf = root.components().collect();
        if !worth(&root, home) {
            return;
        }
        // By file id, not path: `~/Code` and `~/code` are one folder on a
        // case-insensitive disk.
        let Some(id) = folder_id(&root) else { return };
        let r = found.entry(id).or_insert_with(|| Repo {
            name: root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
            path: root.display().to_string(),
            sources: vec![],
            active_ms: git_active(&root),
            board: root.join(".dispatch").is_dir(),
            guarded: guarded(&root, home),
        });
        if !r.sources.contains(&source) {
            r.sources.push(source);
        }
        r.active_ms = r.active_ms.max(active.unwrap_or(0));
    };

    for root in ROOTS {
        for dir in children(&home.join(root)) {
            if dir.join(".git").exists() {
                add(&dir, "folder", None);
            } else {
                children(&dir).iter().filter(|d| d.join(".git").is_dir()).for_each(|d| add(d, "folder", None));
            }
        }
    }
    for (dir, at) in claude_dirs(home) {
        add(&dir, "claude", at);
    }
    let homes = dispatch_homes(home, current_core);
    for h in &homes {
        for p in &h.projects {
            add(Path::new(p), "home", None);
        }
    }

    let mut repos: Vec<Repo> = found.into_values().collect();
    repos.sort_by(|a, b| b.active_ms.cmp(&a.active_ms).then(a.name.cmp(&b.name)));
    repos.truncate(MOST);
    Scan { repos, claude: claude(home), codex: codex(home), homes }
}

/// What tells one folder from another, however its path is written.
#[cfg(unix)]
type FolderId = (u64, u64);
#[cfg(not(unix))]
type FolderId = PathBuf;

#[cfg(unix)]
fn folder_id(dir: &Path) -> Option<FolderId> {
    use std::os::unix::fs::MetadataExt as _;
    std::fs::metadata(dir).ok().map(|m| (m.dev(), m.ino()))
}

#[cfg(not(unix))]
fn folder_id(dir: &Path) -> Option<FolderId> {
    dir.canonicalize().ok()
}

fn children(dir: &Path) -> Vec<PathBuf> {
    let Ok(rd) = std::fs::read_dir(dir) else { return vec![] };
    let mut v: Vec<PathBuf> = rd
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
        .filter(|e| !e.file_name().to_string_lossy().starts_with('.'))
        .map(|e| e.path())
        .collect();
    v.sort();
    v
}

/// The repository a folder is in: the nearest folder up with a `.git`
/// folder. A worktree or a folder inside one (`.git` is a file) is its
/// main repository.
pub fn repo_root(dir: &Path) -> Option<PathBuf> {
    let mut at = Some(dir);
    while let Some(d) = at {
        let git = d.join(".git");
        if git.is_dir() {
            return Some(d.to_path_buf());
        }
        if git.is_file() {
            let text = std::fs::read_to_string(&git).ok()?;
            let gitdir = text.strip_prefix("gitdir:")?.trim();
            // <main>/.git/worktrees/<name> → <main>
            let main = Path::new(gitdir).ancestors().find(|a| a.file_name().is_some_and(|n| n == ".git"))?;
            return main.parent().map(Path::to_path_buf);
        }
        at = d.parent();
    }
    None
}

/// Not the home folder itself, and nothing temporary or in Library.
fn worth(p: &Path, home: &Path) -> bool {
    let s = p.to_string_lossy().replace('\\', "/");
    p != home
        && p.starts_with(home)
        && !p.starts_with(home.join("Library"))
        && !s.contains("/.claude/worktrees/")
        && !s.contains("/node_modules/")
}

fn guarded(p: &Path, home: &Path) -> bool {
    cfg!(target_os = "macos")
        && ["Documents", "Desktop", "Downloads", "Library/Mobile Documents"].iter().any(|g| p.starts_with(home.join(g)))
}

fn mtime_ms(p: &Path) -> Option<u64> {
    let t = std::fs::metadata(p).ok()?.modified().ok()?;
    Some(t.duration_since(UNIX_EPOCH).ok()?.as_millis() as u64)
}

/// The last change git saw: its index, else HEAD.
fn git_active(root: &Path) -> u64 {
    mtime_ms(&root.join(".git/index")).or_else(|| mtime_ms(&root.join(".git/HEAD"))).unwrap_or(0)
}

/// Claude Code's folder name for a path: every character but a letter or
/// digit is `-`.
pub fn claude_folder(path: &str) -> String {
    path.chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect()
}

/// The folders Claude Code was used in (`~/.claude.json` keeps them), each
/// with when its newest session was written.
fn claude_dirs(home: &Path) -> Vec<(PathBuf, Option<u64>)> {
    let Some(cfg) = read_json(&home.join(".claude.json")) else { return vec![] };
    let sessions = home.join(".claude/projects");
    let newest: HashMap<String, u64> = std::fs::read_dir(&sessions)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| Some((e.file_name().to_string_lossy().into_owned(), mtime_ms(&e.path())?)))
        .collect();
    cfg.get("projects")
        .and_then(Value::as_object)
        .map(|projects| {
            projects
                .keys()
                .map(|p| (PathBuf::from(p), newest.get(&claude_folder(p)).copied()))
                .filter(|(p, _)| p.is_dir())
                .collect()
        })
        .unwrap_or_default()
}

fn read_json(p: &Path) -> Option<Value> {
    serde_json::from_slice(&std::fs::read(p).ok()?).ok()
}

/// Claude Code: its model, MCP servers (for every project, and each
/// project's own) and allowed-tool rules.
fn claude(home: &Path) -> Agent {
    let cfg = read_json(&home.join(".claude.json"));
    let settings = read_json(&home.join(".claude/settings.json"));
    let mut a = Agent { found: cfg.is_some() || settings.is_some(), ..Agent::default() };
    if let Some(c) = &cfg {
        a.mcp.extend(names(&c["mcpServers"]).map(|n| Mcp { name: n, scope: "user".into() }));
        if let Some(ps) = c["projects"].as_object() {
            for (p, v) in ps {
                a.mcp.extend(names(&v["mcpServers"]).map(|n| Mcp { name: n, scope: p.clone() }));
            }
        }
    }
    if let Some(s) = &settings {
        a.model = s["model"].as_str().map(str::to_owned);
        a.rules = s["permissions"]["allow"].as_array().map_or(0, Vec::len);
    }
    a
}

fn names(v: &Value) -> impl Iterator<Item = String> + '_ {
    v.as_object().into_iter().flat_map(|o| o.keys().cloned())
}

/// Codex: its model and MCP servers, from `~/.codex/config.toml`.
fn codex(home: &Path) -> Agent {
    match std::fs::read_to_string(home.join(".codex/config.toml")) {
        Ok(text) => codex_config(&text),
        Err(_) => Agent::default(),
    }
}

/// Reads only what setup shows: the top-level `model` and each
/// `[mcp_servers.<name>]` table (not its sub-tables).
pub fn codex_config(text: &str) -> Agent {
    let mut a = Agent { found: true, ..Agent::default() };
    let mut top = true;
    for line in text.lines().map(str::trim) {
        if let Some(h) = line.strip_prefix('[').and_then(|l| l.strip_suffix(']')) {
            top = false;
            if let Some(name) = h.strip_prefix("mcp_servers.")
                && !name.contains('.')
            {
                a.mcp.push(Mcp { name: name.trim_matches('"').to_owned(), scope: "user".into() });
            }
        } else if top && let Some(v) = line.strip_prefix("model").map(str::trim_start).and_then(|l| l.strip_prefix('=')) {
            a.model = Some(v.trim().trim_matches('"').to_owned());
        }
    }
    a
}

/// Older Dispatch homes (`~/.dispatch*`) other than the one in use, and the
/// projects each core session there had, read with `sqlite3 -readonly`.
fn dispatch_homes(home: &Path, current: Option<&Path>) -> Vec<Home> {
    let Ok(rd) = std::fs::read_dir(home) else { return vec![] };
    let mut out = vec![];
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().into_owned();
        let dir = e.path();
        if !name.starts_with(".dispatch") || !dir.is_dir() {
            continue;
        }
        let mut dbs = vec![];
        for base in [dir.join("core"), dir.clone()] {
            if current.is_some_and(|c| c == base) {
                continue;
            }
            dbs.extend(children(&base).into_iter().map(|s| s.join("machine.db")).filter(|d| d.is_file()));
        }
        let mut projects: Vec<String> = dbs.iter().flat_map(|db| home_projects(db)).collect();
        projects.sort();
        projects.dedup();
        if !projects.is_empty() {
            out.push(Home { path: dir.display().to_string(), projects });
        }
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    out
}

fn home_projects(db: &Path) -> Vec<String> {
    // Older Dispatch homes are Macs': Windows has neither them nor this.
    let out = Command::new("/usr/bin/sqlite3")
        .args(["-readonly", "-noheader", "-list"])
        .arg(db)
        .arg("SELECT path FROM projects;")
        .output();
    match out {
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout)
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .map(str::to_owned)
            .collect(),
        _ => vec![],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn claude_names_a_folder_with_dashes() {
        assert_eq!(claude_folder("/Users/w/.dispatch-next/core"), "-Users-w--dispatch-next-core");
    }

    #[test]
    fn codex_gives_its_model_and_servers_but_not_their_tables() {
        let a = codex_config(
            "model = \"gpt-5.5\"\nmodel_reasoning_effort = \"xhigh\"\n[mcp_servers.posthog]\ncommand = \"x\"\n\
             [mcp_servers.posthog.env]\nK = \"v\"\n[mcp_servers.\"carto\"]\n[profiles.fast]\nmodel = \"other\"\n",
        );
        assert_eq!(a.model.as_deref(), Some("gpt-5.5"));
        let names: Vec<_> = a.mcp.iter().map(|m| m.name.as_str()).collect();
        assert_eq!(names, ["posthog", "carto"]);
    }

    #[test]
    fn a_worktree_and_a_subfolder_are_their_main_repository() {
        let d = tempfile::tempdir().unwrap();
        let main = d.path().join("app");
        std::fs::create_dir_all(main.join(".git/worktrees/wt")).unwrap();
        std::fs::create_dir_all(main.join("web/src")).unwrap();
        let wt = d.path().join("wt");
        std::fs::create_dir_all(&wt).unwrap();
        std::fs::write(wt.join(".git"), format!("gitdir: {}\n", main.join(".git/worktrees/wt").display())).unwrap();
        assert_eq!(repo_root(&main.join("web/src")), Some(main.clone()));
        assert_eq!(repo_root(&wt), Some(main));
        assert_eq!(repo_root(d.path()), None);
    }

    #[test]
    fn a_scan_finds_folders_claude_dirs_and_old_homes_and_flags_boards() {
        let d = tempfile::tempdir().unwrap();
        let home = d.path();
        let a = home.join("Sites/alpha");
        let b = home.join("Documents/notes-app");
        std::fs::create_dir_all(a.join(".git")).unwrap();
        std::fs::create_dir_all(a.join(".dispatch")).unwrap();
        std::fs::create_dir_all(b.join(".git")).unwrap();
        std::fs::create_dir_all(home.join("Code/ml/.git")).unwrap();
        std::fs::write(
            home.join(".claude.json"),
            serde_json::json!({
                "mcpServers": { "posthog": {} },
                "projects": { b.display().to_string(): { "mcpServers": { "linear": {} } }, "/nowhere": {} }
            })
            .to_string(),
        )
        .unwrap();
        let s = scan(home, None);
        let paths: Vec<_> = s.repos.iter().map(|r| r.name.as_str()).collect();
        assert!(paths.contains(&"alpha") && paths.contains(&"notes-app"), "{paths:?}");
        assert_eq!(s.repos.iter().filter(|r| r.name == "ml").count(), 1, "~/Code and ~/code once");
        let alpha = s.repos.iter().find(|r| r.name == "alpha").unwrap();
        assert!(alpha.board && !alpha.guarded && alpha.sources == ["folder"]);
        let notes = s.repos.iter().find(|r| r.name == "notes-app").unwrap();
        assert!(notes.guarded == cfg!(target_os = "macos") && notes.sources == ["claude"]);
        assert!(s.claude.found);
        assert_eq!(s.claude.mcp.len(), 2);
        assert!(!s.codex.found);
    }
}
