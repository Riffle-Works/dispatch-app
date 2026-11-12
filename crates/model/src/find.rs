//! Finding a core: use the one running, else start an installed one, else say
//! where we looked so the window can offer to install one.
//!
//! The order of places to look is decided here from plain values (a setting,
//! the environment, the app's own folder, `PATH`), so it tests without a disk.

use std::ffi::OsStr;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use core_client::CorePaths;

/// The core's program name until phase 11 renames it to `dispatch`.
pub const CORE_PROGRAM: &str = "dispatch-core";

/// What a person can run to install a core, shown when there is none.
/// Phase 11 replaces it with the install script.
pub const INSTALL_HINT: &str =
    "cargo install --locked --git https://github.com/wsoule/dispatch-core dispatch-core";

/// Where a core program may be, in the order to try them: the person's
/// setting, `DISPATCH_CORE_BIN`, beside the app, each `PATH` entry, then
/// `~/.cargo/bin`. Duplicates are dropped.
pub fn candidates(
    setting: Option<&Path>,
    env_bin: Option<&OsStr>,
    app_dir: Option<&Path>,
    path_var: Option<&OsStr>,
    home: Option<&Path>,
) -> Vec<PathBuf> {
    let mut out: Vec<PathBuf> = Vec::new();
    let mut push = |p: PathBuf| {
        if !out.contains(&p) {
            out.push(p);
        }
    };
    if let Some(s) = setting {
        push(s.to_path_buf());
    }
    if let Some(e) = env_bin.filter(|e| !e.is_empty()) {
        push(PathBuf::from(e));
    }
    if let Some(d) = app_dir {
        push(d.join(CORE_PROGRAM));
    }
    for dir in path_var.map(std::env::split_paths).into_iter().flatten() {
        if !dir.as_os_str().is_empty() {
            push(dir.join(CORE_PROGRAM));
        }
    }
    if let Some(h) = home {
        push(h.join(".cargo/bin").join(CORE_PROGRAM));
    }
    out
}

/// `candidates` read from this process's environment.
pub fn candidates_from_env(setting: Option<&Path>) -> Vec<PathBuf> {
    let exe = std::env::current_exe().ok();
    candidates(
        setting,
        std::env::var_os("DISPATCH_CORE_BIN").as_deref(),
        exe.as_deref().and_then(Path::parent),
        std::env::var_os("PATH").as_deref(),
        std::env::home_dir().as_deref(),
    )
}

/// The first candidate that is an executable file.
pub fn installed(candidates: &[PathBuf]) -> Option<PathBuf> {
    candidates.iter().find(|p| is_executable(p)).cloned()
}

fn is_executable(p: &Path) -> bool {
    std::fs::metadata(p).is_ok_and(|m| m.is_file() && m.permissions().mode() & 0o111 != 0)
}

/// Starts the installed core in the background for `paths`' session.
///
/// Any command starts the core when none runs; `project list` is the
/// cheapest one that does (`core status` only reports).
pub fn start(bin: &Path, paths: &CorePaths) -> std::io::Result<()> {
    let home = paths.dir.parent().unwrap_or(Path::new("/"));
    let out = Command::new(bin)
        .args(["project", "list", "--json"])
        .env("DISPATCH_CORE_HOME", home)
        .env("DISPATCH_SESSION", &paths.session)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .output()?;
    if out.status.success() {
        Ok(())
    } else {
        let err = String::from_utf8_lossy(&out.stderr);
        Err(std::io::Error::other(format!(
            "{} could not start a core ({}): {}",
            bin.display(),
            out.status,
            err.trim()
        )))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_setting_comes_first_and_path_entries_in_order() {
        let got = candidates(
            Some(Path::new("/opt/mine")),
            Some(OsStr::new("/env/dispatch-core")),
            Some(Path::new("/Applications/Dispatch.app/Contents/MacOS")),
            Some(OsStr::new("/usr/local/bin::/usr/bin")),
            Some(Path::new("/Users/me")),
        );
        let got: Vec<&str> = got.iter().map(|p| p.to_str().unwrap()).collect();
        assert_eq!(
            got,
            [
                "/opt/mine",
                "/env/dispatch-core",
                "/Applications/Dispatch.app/Contents/MacOS/dispatch-core",
                "/usr/local/bin/dispatch-core",
                "/usr/bin/dispatch-core",
                "/Users/me/.cargo/bin/dispatch-core",
            ]
        );
    }

    #[test]
    fn nothing_found_is_none_and_duplicates_are_dropped() {
        let got = candidates(
            None,
            Some(OsStr::new("")),
            None,
            Some(OsStr::new("/a:/a")),
            None,
        );
        assert_eq!(got, [PathBuf::from("/a/dispatch-core")]);
        assert_eq!(installed(&[PathBuf::from("/no/such/dispatch-core")]), None);
    }

    #[test]
    fn only_an_executable_file_counts_as_installed() {
        let dir = tempfile::tempdir().unwrap();
        let plain = dir.path().join("plain");
        std::fs::write(&plain, "x").unwrap();
        let exec = dir.path().join("exec");
        std::fs::write(&exec, "#!/bin/sh\n").unwrap();
        std::fs::set_permissions(&exec, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert_eq!(
            installed(&[dir.path().to_path_buf(), plain, exec.clone()]),
            Some(exec)
        );
    }
}
