//! The app updating itself: find the newest release of Dispatch, and on the
//! person's yes download its disk image, check that Dispatch's Developer ID
//! signed the app inside, put it where this app is, restart the core on the
//! new version and reopen the window.
//!
//! The rules are `scripts/install.sh`'s: the newest non-draft, non-prerelease
//! `app-v*` release on `Riffle-Works/dispatch-app` with a `Dispatch_<ver>_universal.dmg`,
//! and the app in it signed by team `6G9AQYBJ47` as `foo.dispatch.Dispatch`.
//!
//! Agents keep running. They run in terminals the core holds, and each
//! terminal's holder is its own process that outlives the core: the core
//! stops, the new one starts and reattaches to every holder (as
//! `dispatch-core update` does for a core installed on its own). So the core
//! restarts at once, live runs or not, instead of waiting for them to end.
//!
//! Only an app inside a bundle updates; a window built from source has nothing
//! to replace, so it never looks unless `DISPATCH_UPDATE_API` says where to.

use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

/// Where releases are listed, as `scripts/install.sh` reads them.
pub const RELEASES: &str =
    "https://api.github.com/repos/Riffle-Works/dispatch-app/releases?per_page=100";
/// Replaces `RELEASES`: a `file://` or `http://localhost` list in tests,
/// whose downloads may then be local too.
pub const API_ENV: &str = "DISPATCH_UPDATE_API";
/// The app's bundle id and the Developer ID team that must have signed it.
pub const BUNDLE_ID: &str = "foo.dispatch.Dispatch";
pub const TEAM_ID: &str = "6G9AQYBJ47";
/// This app's version, as its releases are tagged (`app-v<version>`).
pub const CURRENT: &str = env!("CARGO_PKG_VERSION");
/// The most a release list or a disk image may be.
const MOST_LIST: &str = "20000000";
const MOST_DMG: &str = "1000000000";

/// What agents running now can expect, said before and while updating.
pub const AGENTS_KEEP_RUNNING: &str = "Running agents keep running: their terminals outlive the core, which restarts on the new version.";

/// Said when this window does not run from Dispatch.app.
#[cfg(windows)]
pub const NOT_A_BUNDLE: &str =
    "Dispatch does not update itself on Windows yet: run a newer installer over this one.";
/// Said when this window does not run from Dispatch.app.
#[cfg(not(windows))]
pub const NOT_A_BUNDLE: &str = "This window does not run from Dispatch.app (it was built from source), so it does not update itself.";

/// What `update()` hands mods before anything was looked for: `current`,
/// `enabled` (whether this app can update), `latest` (a newer release, once
/// found), `busy` and `error` (words), `checkedAtMs` and `note` (what
/// happens to running agents).
pub fn initial_state() -> Value {
    json!({
        "current": CURRENT,
        "enabled": enabled(),
        "latest": null,
        "busy": null,
        "error": null,
        "checkedAtMs": null,
        "note": AGENTS_KEEP_RUNNING,
    })
}

/// A version as `major.minor.patch`; nothing else is a release.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub struct Version(pub u64, pub u64, pub u64);

impl Version {
    pub fn parse(s: &str) -> Option<Version> {
        let mut parts = s.split('.');
        let mut next = || -> Option<u64> {
            let p = parts.next()?;
            (!p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
                .then(|| p.parse().ok())
                .flatten()
        };
        let v = Version(next()?, next()?, next()?);
        parts.next().is_none().then_some(v)
    }
}

impl std::fmt::Display for Version {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}.{}.{}", self.0, self.1, self.2)
    }
}

/// A release of the app that may be installed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Release {
    pub version: String,
    pub tag: String,
    pub dmg: String,
    /// The release's page, for its notes.
    pub page: Option<String>,
}

/// The newest release in a GitHub releases list: not a draft, not a
/// prerelease, tagged `app-v<major.minor.patch>`, with a universal DMG.
pub fn newest(list: &Value) -> Option<Release> {
    list.as_array()?
        .iter()
        .filter(|r| r["draft"] != Value::Bool(true) && r["prerelease"] != Value::Bool(true))
        .filter_map(|r| {
            let tag = r["tag_name"].as_str()?;
            let version = Version::parse(tag.strip_prefix("app-v")?)?;
            let dmg = r["assets"].as_array()?.iter().find_map(|a| {
                let name = a["name"].as_str()?;
                let ok = name.starts_with("Dispatch_") && name.ends_with("_universal.dmg");
                ok.then(|| a["browser_download_url"].as_str().map(str::to_owned))
                    .flatten()
            })?;
            Some((
                version,
                Release {
                    version: version.to_string(),
                    tag: tag.to_owned(),
                    dmg,
                    page: r["html_url"].as_str().map(str::to_owned),
                },
            ))
        })
        .max_by_key(|(v, _)| *v)
        .map(|(_, r)| r)
}

/// The release to offer: the newest, when it is newer than `current`.
pub fn newer_than(current: &str, list: &Value) -> Option<Release> {
    let current = Version::parse(current)?;
    newest(list).filter(|r| Version::parse(&r.version).is_some_and(|v| v > current))
}

/// The `.app` folder a program inside `Contents/MacOS` belongs to.
pub fn bundle_of(exe: &Path) -> Option<PathBuf> {
    let exe = std::fs::canonicalize(exe).ok()?;
    let macos = exe.parent()?;
    let contents = macos.parent()?;
    let app = contents.parent()?;
    let is_bundle = macos.file_name()? == "MacOS"
        && contents.file_name()? == "Contents"
        && app.extension().is_some_and(|e| e == "app");
    is_bundle.then(|| app.to_path_buf())
}

/// This app's bundle, if it runs from one.
pub fn this_bundle() -> Option<PathBuf> {
    bundle_of(&std::env::current_exe().ok()?)
}

/// Whether this app looks for updates: it runs from a bundle, or a test
/// pointed it at a list.
pub fn enabled() -> bool {
    std::env::var_os(API_ENV).is_some() || this_bundle().is_some()
}

fn list_url() -> String {
    std::env::var(API_ENV).unwrap_or_else(|_| RELEASES.to_owned())
}

/// Runs `curl` for `url`: https only, unless `DISPATCH_UPDATE_API` points at
/// local files or a local server. `to` writes the body there instead of
/// returning it.
fn curl(url: &str, most: &str, to: Option<&Path>) -> Result<Vec<u8>, String> {
    let protocols = if std::env::var_os(API_ENV).is_some() {
        "=https,http,file"
    } else {
        "=https"
    };
    let mut cmd = Command::new("curl");
    cmd.args(["-fsSL", "--max-filesize", most])
        .args(["--proto", protocols, "--proto-redir", protocols])
        .args(["-H", "Accept: application/vnd.github+json"]);
    if let Some(path) = to {
        cmd.arg("-o").arg(path).args(["--max-time", "1800"]);
    } else {
        cmd.args(["--max-time", "60"]);
    }
    let out = cmd
        .arg(url)
        .stdin(Stdio::null())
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

/// Reads the releases list and says whether a newer app is out.
pub fn check() -> Result<Option<Release>, String> {
    let url = list_url();
    let list: Value = serde_json::from_slice(&curl(&url, MOST_LIST, None)?)
        .map_err(|e| format!("the release list at {url} is not JSON: {e}"))?;
    Ok(newer_than(CURRENT, &list))
}

/// The steps of an install, as words the window shows while it works.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Step {
    Downloading,
    Checking,
    Replacing,
    RestartingCore,
}

impl Step {
    pub fn words(self, version: &str) -> String {
        match self {
            Step::Downloading => format!("Downloading Dispatch {version}"),
            Step::Checking => "Checking its signature".into(),
            Step::Replacing => "Replacing the app".into(),
            Step::RestartingCore => "Restarting the core on the new version".into(),
        }
    }
}

/// What an install did, for the window to say and act on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Installed {
    /// The program to start in place of this one.
    pub program: PathBuf,
    /// Whether the core was restarted on the new version.
    pub core_restarted: bool,
    /// Why the core was not restarted, or how restarting it went wrong.
    pub core_note: Option<String>,
}

/// Where the core the app uses is, when it is the one inside `bundle`: then
/// an update replaces it and the core restarts on the new version. A core
/// installed some other way (a setting, `PATH`, cargo) is left as it is.
pub fn bundled_core(bundle: &Path, core_bin: Option<&Path>) -> Option<PathBuf> {
    let core = std::fs::canonicalize(core_bin?).ok()?;
    let inside = std::fs::canonicalize(bundle).ok()?.join("Contents/MacOS");
    (core.parent() == Some(inside.as_path())).then_some(core)
}

/// Downloads `release`, checks it and puts it in place of `bundle`, then
/// restarts the core if it is the bundle's (`core_bin`, for `paths`'
/// session). `step` hears each step as it starts.
pub fn install(
    release: &Release,
    bundle: &Path,
    core_bin: Option<&Path>,
    paths: &core_client::CorePaths,
    step: &dyn Fn(Step),
) -> Result<Installed, String> {
    let restart_core = bundled_core(bundle, core_bin);
    let parent = bundle
        .parent()
        .ok_or_else(|| format!("{} has no folder", bundle.display()))?;
    let work = tempfile::Builder::new()
        .prefix("dispatch-update.")
        .tempdir()
        .map_err(|e| format!("could not make a folder to work in: {e}"))?;

    step(Step::Downloading);
    let dmg = work.path().join("Dispatch.dmg");
    curl(&release.dmg, MOST_DMG, Some(&dmg))?;

    step(Step::Checking);
    let mount = work.path().join("mnt");
    std::fs::create_dir(&mount).map_err(|e| e.to_string())?;
    let mounted = Mounted::attach(&dmg, &mount)?;
    let src = mount.join("Dispatch.app");
    if !src.is_dir() {
        return Err("the disk image holds no Dispatch.app".into());
    }
    verify(&src)?;
    let version = plist_string(&src, "CFBundleShortVersionString");
    if version.as_deref() != Some(release.version.as_str()) {
        return Err(format!(
            "the disk image for {} holds Dispatch {}; not installing it",
            release.tag,
            version.as_deref().unwrap_or("of no version")
        ));
    }

    step(Step::Replacing);
    let name = bundle
        .file_name()
        .ok_or_else(|| format!("{} has no name", bundle.display()))?
        .to_string_lossy()
        .into_owned();
    let staged = parent.join(format!(".{name}.updating"));
    let old = parent.join(format!(".{name}.old"));
    remove(&staged)?;
    run(
        Command::new("/usr/bin/ditto").arg(&src).arg(&staged),
        "copy the new app",
    )?;
    drop(mounted);
    // The copy is checked again: it is what will run.
    verify(&staged)?;
    remove(&old)?;
    std::fs::rename(bundle, &old)
        .map_err(|e| format!("could not move {} aside: {e}", bundle.display()))?;
    if let Err(e) = std::fs::rename(&staged, bundle) {
        let back = std::fs::rename(&old, bundle);
        return Err(format!(
            "could not put the new app at {}: {e}{}",
            bundle.display(),
            if back.is_err() {
                format!("; the old one is at {}", old.display())
            } else {
                String::new()
            }
        ));
    }
    // Running programs keep the files they opened, so the old app (this
    // process) and the old core run on until they stop.
    remove(&old).ok();
    let program = bundle.join("Contents/MacOS/dispatch-app");

    let (core_restarted, core_note) = match restart_core {
        None => (
            false,
            Some(match core_bin {
                Some(bin) => format!(
                    "The core this app uses ({}) is not the app's own, so it was left as it is.",
                    bin.display()
                ),
                None => "No core was found; the app starts its own when it opens.".into(),
            }),
        ),
        Some(core) => {
            step(Step::RestartingCore);
            match restart(&core, paths) {
                Ok(()) => (true, None),
                Err(e) => (false, Some(e)),
            }
        }
    };
    Ok(Installed {
        program,
        core_restarted,
        core_note,
    })
}

/// The new core, started in place of the running one. Its holders keep the
/// terminals, so the agents in them never stop.
fn restart(core: &Path, paths: &core_client::CorePaths) -> Result<(), String> {
    let home = paths.dir.parent().unwrap_or(Path::new("/"));
    run(
        Command::new(core)
            .args(["core", "restart"])
            .env("DISPATCH_CORE_HOME", home)
            .env("DISPATCH_SESSION", &paths.session),
        "restart the core",
    )
}

/// Whether Dispatch's Developer ID signed the app at `app`, sealing it whole.
pub fn verify(app: &Path) -> Result<(), String> {
    let requirement = format!(
        "=identifier \"{BUNDLE_ID}\" and anchor apple generic and certificate leaf[subject.OU] = \"{TEAM_ID}\""
    );
    let out = Command::new("/usr/bin/codesign")
        .args(["--verify", "--deep", "--strict", "-R"])
        .arg(requirement)
        .arg(app)
        .output()
        .map_err(|e| format!("could not run codesign: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(format!(
            "the new Dispatch.app is not signed by team {TEAM_ID}; not installing it ({})",
            String::from_utf8_lossy(&out.stderr).trim()
        ))
    }
}

fn plist_string(app: &Path, key: &str) -> Option<String> {
    let out = Command::new("/usr/libexec/PlistBuddy")
        .args(["-c", &format!("Print :{key}")])
        .arg(app.join("Contents/Info.plist"))
        .output()
        .ok()?;
    out.status
        .success()
        .then(|| String::from_utf8_lossy(&out.stdout).trim().to_owned())
}

fn run(cmd: &mut Command, what: &str) -> Result<(), String> {
    let out = cmd
        .stdin(Stdio::null())
        .output()
        .map_err(|e| format!("could not {what}: {e}"))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(format!(
            "could not {what}: {}",
            String::from_utf8_lossy(&out.stderr).trim()
        ))
    }
}

fn remove(p: &Path) -> Result<(), String> {
    match std::fs::remove_dir_all(p) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => {
            Err(format!("could not remove {}: {e}", p.display()))
        }
        _ => Ok(()),
    }
}

/// A disk image attached read-only, detached when dropped.
struct Mounted(PathBuf);

impl Mounted {
    fn attach(dmg: &Path, at: &Path) -> Result<Mounted, String> {
        run(
            Command::new("/usr/bin/hdiutil")
                .args(["attach", "-quiet", "-nobrowse", "-readonly", "-noautoopen"])
                .arg("-mountpoint")
                .arg(at)
                .arg(dmg),
            "open the disk image",
        )?;
        Ok(Mounted(at.to_path_buf()))
    }
}

impl Drop for Mounted {
    fn drop(&mut self) {
        let _ = Command::new("/usr/bin/hdiutil")
            .args(["detach", "-quiet"])
            .arg(&self.0)
            .output();
    }
}

/// Only Dispatch.app replaces itself, so there is nothing to reopen.
#[cfg(not(unix))]
pub fn reopen_after(_pid: u32, _program: &Path) -> Result<(), String> {
    Err(NOT_A_BUNDLE.into())
}

/// Starts `program` once this process (`pid`) has gone, with this process's
/// arguments and environment, in its own process group so that it outlives
/// whatever started this one.
#[cfg(unix)]
pub fn reopen_after(pid: u32, program: &Path) -> Result<(), String> {
    use std::os::unix::process::CommandExt as _;
    let args: Vec<String> = std::env::args().skip(1).collect();
    Command::new("/bin/sh")
        .arg("-c")
        .arg("while kill -0 \"$0\" 2>/dev/null; do sleep 0.1; done; exec \"$@\"")
        .arg(pid.to_string())
        .arg(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .process_group(0)
        .spawn()
        .map(drop)
        .map_err(|e| format!("could not reopen the app: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn release(tag: &str, draft: bool, pre: bool, asset: &str) -> Value {
        json!({
            "tag_name": tag, "draft": draft, "prerelease": pre,
            "html_url": format!("https://github.com/Riffle-Works/dispatch-app/releases/tag/{tag}"),
            "assets": [{"name": asset, "browser_download_url": format!("https://example.test/{asset}")}],
        })
    }

    #[test]
    fn versions_are_three_numbers() {
        assert_eq!(Version::parse("1.0.2"), Some(Version(1, 0, 2)));
        assert!(Version::parse("1.10.0") > Version::parse("1.9.9"));
        for bad in [
            "1.0",
            "1.0.2.3",
            "1.0.2-beta",
            "v1.0.2",
            "",
            "1..2",
            "1.0.+2",
        ] {
            assert_eq!(Version::parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn the_newest_app_release_wins_whatever_the_order() {
        let list = json!([
            release("core-v9.0.0", false, false, "Dispatch_9.0.0_universal.dmg"),
            release("app-v1.0.3", true, false, "Dispatch_1.0.3_universal.dmg"),
            release("app-v1.0.4", false, true, "Dispatch_1.0.4_universal.dmg"),
            release("app-v1.0.1", false, false, "Dispatch_1.0.1_universal.dmg"),
            release("app-v1.0.2", false, false, "Dispatch_1.0.2_universal.dmg"),
            release("app-v2.0.0", false, false, "Dispatch_2.0.0_arm64.dmg"),
            release("app-vnext", false, false, "Dispatch_next_universal.dmg"),
        ]);
        let r = newest(&list).unwrap();
        assert_eq!(r.version, "1.0.2");
        assert_eq!(r.tag, "app-v1.0.2");
        assert_eq!(r.dmg, "https://example.test/Dispatch_1.0.2_universal.dmg");

        assert_eq!(
            newer_than("1.0.1", &list).map(|r| r.version),
            Some("1.0.2".into())
        );
        assert_eq!(newer_than("1.0.2", &list), None);
        assert_eq!(newer_than("1.1.0", &list), None);
        assert_eq!(
            newer_than("1.0.1", &json!({"message": "rate limited"})),
            None
        );
    }

    #[test]
    fn only_a_program_in_contents_macos_has_a_bundle() {
        let dir = tempfile::tempdir().unwrap();
        let macos = dir.path().join("Dispatch.app/Contents/MacOS");
        std::fs::create_dir_all(&macos).unwrap();
        let exe = macos.join("dispatch-app");
        std::fs::write(&exe, "").unwrap();
        let bundle = std::fs::canonicalize(dir.path().join("Dispatch.app")).unwrap();
        assert_eq!(bundle_of(&exe), Some(bundle.clone()));

        let loose = dir.path().join("target/debug");
        std::fs::create_dir_all(&loose).unwrap();
        std::fs::write(loose.join("dispatch-app"), "").unwrap();
        assert_eq!(bundle_of(&loose.join("dispatch-app")), None);

        // The core restarts only when it is the one inside the bundle.
        let core = macos.join("dispatch-core");
        std::fs::write(&core, "").unwrap();
        assert!(bundled_core(&bundle, Some(&core)).is_some());
        assert_eq!(
            bundled_core(&bundle, Some(&loose.join("dispatch-app"))),
            None
        );
        assert_eq!(bundled_core(&bundle, None), None);
    }
}
