//! Runs the real app for a test: its own app folder under `/tmp`, its own
//! core (or none), driven only through `dispatch-app`'s own commands, as an
//! agent would drive it. Dropping it quits the window, and kills the exact
//! process it started if the window does not go.

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Output, Stdio};
use std::time::{Duration, Instant};

use serde_json::Value;
use test_core::TestCore;

pub const BIN: &str = env!("CARGO_BIN_EXE_dispatch-app");

#[derive(Debug)]
pub struct App {
    pub child: Child,
    /// The test's folder: the app folder, a HOME and a core home under it.
    pub root: PathBuf,
    pub env: Vec<(String, String)>,
}

/// Where a test may keep screenshots: `target/window-shots/`.
pub fn shots_dir() -> PathBuf {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../target/window-shots");
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

impl App {
    /// Opens the window against `core`, or with no core anywhere it would look.
    pub fn open(core: Option<&TestCore>) -> App {
        let folder = tempfile::Builder::new()
            .prefix("dapp-app")
            .tempdir_in("/tmp")
            .unwrap();
        // Kept after the test so a second window can reopen it, and the shots and log looked at.
        App::open_at(&folder.keep(), core)
    }

    /// Opens the window on a folder an earlier window used.
    pub fn open_at(folder: &Path, core: Option<&TestCore>) -> App {
        App::open_with(folder, core, &[])
    }

    /// Opens the window on `folder` with `extra` in its environment (a
    /// window size, a stand-in for the coding agent).
    pub fn open_with(folder: &Path, core: Option<&TestCore>, extra: &[(&str, &str)]) -> App {
        let mut env = vec![
            (
                "DISPATCH_APP_HOME".to_owned(),
                folder.join("app").display().to_string(),
            ),
            ("DISPATCH_APP_SIZE".to_owned(), "1100x700".to_owned()),
            // The hub list is a missing local file unless a test brings its own.
            (
                "DISPATCH_HUB_URL".to_owned(),
                format!("file://{}", folder.join("no-hub.json").display()),
            ),
            // Addresses a mod opens land in this file, never in a browser.
            (
                "DISPATCH_APP_BROWSER_LOG".to_owned(),
                folder.join("app").join("browser.log").display().to_string(),
            ),
            // A HOME of its own, so no core under ~/.cargo/bin is found by accident.
            ("HOME".to_owned(), folder.join("home").display().to_string()),
            (
                "PATH".to_owned(),
                "/usr/bin:/bin:/usr/sbin:/sbin".to_owned(),
            ),
        ];
        let (core_home, session, bin) = core.map_or_else(
            || {
                (
                    folder.join("core").display().to_string(),
                    "nocore".to_owned(),
                    String::new(),
                )
            },
            |c| {
                (
                    c.core_home().display().to_string(),
                    c.session.clone(),
                    c.bin.display().to_string(),
                )
            },
        );
        env.push(("DISPATCH_CORE_HOME".into(), core_home));
        env.push(("DISPATCH_SESSION".into(), session));
        env.push(("DISPATCH_CORE_BIN".into(), bin));
        for (k, v) in extra {
            env.retain(|(key, _)| key != k);
            env.push(((*k).to_owned(), (*v).to_owned()));
        }
        std::fs::create_dir_all(folder.join("home")).unwrap();
        let log = std::fs::File::create(folder.join("app.log")).unwrap();
        let child = Command::new(BIN)
            .env_clear()
            .envs(env.iter().cloned())
            .stdout(log.try_clone().unwrap())
            .stderr(log)
            .stdin(Stdio::null())
            .spawn()
            .unwrap();
        let app = App {
            child,
            root: folder.to_path_buf(),
            env,
        };
        app.wait_for("the window to answer", 60, |s| {
            s["frames"].as_u64().unwrap_or(0) > 0
        });
        app
    }

    /// A fresh test folder under `/tmp`, kept after the test.
    pub fn folder() -> PathBuf {
        tempfile::Builder::new()
            .prefix("dapp-app")
            .tempdir_in("/tmp")
            .unwrap()
            .keep()
    }

    pub fn home(&self) -> PathBuf {
        self.root.join("app")
    }

    /// Runs `dispatch-app <args>` against this window.
    pub fn cli(&self, args: &[&str]) -> Output {
        Command::new(BIN)
            .env_clear()
            .envs(self.env.iter().cloned())
            .args(args)
            .output()
            .unwrap()
    }

    /// Runs `dispatch-app <args>` from the folder `dir`, as a shell there would.
    pub fn cli_in(&self, dir: &Path, args: &[&str]) -> Output {
        Command::new(BIN)
            .env_clear()
            .envs(self.env.iter().cloned())
            .current_dir(dir)
            .args(args)
            .output()
            .unwrap()
    }

    /// `dispatch-app <args> --json`, parsed; panics when it fails.
    pub fn json(&self, args: &[&str]) -> Value {
        let mut a = args.to_vec();
        a.push("--json");
        let out = self.cli(&a);
        let text = String::from_utf8_lossy(&out.stdout);
        assert!(
            out.status.success(),
            "dispatch-app {args:?} failed: {text}{}",
            String::from_utf8_lossy(&out.stderr)
        );
        serde_json::from_str(&text).unwrap_or_else(|e| panic!("dispatch-app {args:?}: {e}: {text}"))
    }

    pub fn status(&self) -> Value {
        self.json(&["status"])
    }

    /// Polls `status` until `ok` holds, or fails after `secs` saying what was awaited.
    pub fn wait_for(&self, what: &str, secs: u64, ok: impl Fn(&Value) -> bool) -> Value {
        let deadline = Instant::now() + Duration::from_secs(secs);
        let mut last = Value::Null;
        while Instant::now() < deadline {
            let out = self.cli(&["status", "--json"]);
            if out.status.success()
                && let Ok(v) = serde_json::from_slice::<Value>(&out.stdout)
            {
                if ok(&v) {
                    return v;
                }
                last = v;
            }
            std::thread::sleep(Duration::from_millis(200));
        }
        let log = std::fs::read_to_string(self.root.join("app.log")).unwrap_or_default();
        panic!("timed out waiting for {what}; last status: {last:#}\napp log:\n{log}");
    }

    /// The panel entry for `name` in a status.
    pub fn panel(status: &Value, name: &str) -> Value {
        status["panels"]
            .as_array()
            .unwrap()
            .iter()
            .find(|p| p["mod"] == name)
            .cloned()
            .unwrap_or(Value::Null)
    }

    /// What the layout's first stack shows, wherever the layout puts it.
    pub fn shows(status: &Value) -> Value {
        fn find(node: &Value) -> Option<Value> {
            if node.get("stack").is_some() {
                return Some(node["shows"].clone());
            }
            ["row", "column"]
                .iter()
                .filter_map(|k| node[*k].as_array())
                .flatten()
                .find_map(find)
        }
        find(&status["layout"]["tree"]).unwrap_or(Value::Null)
    }

    /// A screenshot of the window, after a pause for the frame to settle.
    pub fn shot(&self, name: &str) -> PathBuf {
        std::thread::sleep(Duration::from_millis(700));
        let path = shots_dir().join(name);
        let out = self.cli(&["shot", path.to_str().unwrap()]);
        assert!(
            out.status.success(),
            "shot failed: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        path
    }

    pub fn write(&self, rel: &str, text: &str) {
        let p = self.home().join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(p, text).unwrap();
    }

    pub fn read(&self, rel: &str) -> Option<String> {
        std::fs::read_to_string(self.home().join(rel)).ok()
    }
}

impl Drop for App {
    fn drop(&mut self) {
        self.cli(&["quit"]);
        let deadline = Instant::now() + Duration::from_secs(10);
        while Instant::now() < deadline {
            if let Ok(Some(_)) = self.child.try_wait() {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        self.child.kill().ok();
        self.child.wait().ok();
    }
}
