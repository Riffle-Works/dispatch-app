//! An isolated core for tests: its own `DISPATCH_CORE_HOME` under `/tmp` and
//! its own `DISPATCH_SESSION`, never `~/.dispatch`. Dropping it kills every
//! terminal it holds (holders outlive a core by design) and stops the core.
//!
//! The core binary comes from `DISPATCH_CORE_BIN`. Without one, `start`
//! returns `None` and says so, and the test passes without checking anything;
//! `just check` sets it.

use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::sync::atomic::{AtomicU32, Ordering};

use core_client::{Client, CorePaths};
use serde_json::{Value, json};

#[derive(Debug)]
pub struct TestCore {
    pub bin: PathBuf,
    pub home: tempfile::TempDir,
    pub session: String,
}

static NEXT: AtomicU32 = AtomicU32::new(0);

/// What a Dispatch run's shell sets for the core it belongs to.
const INHERITED: [&str; 4] = [
    "DISPATCH_SESSION_TOKEN",
    "DISPATCH_RUN",
    "DISPATCH_IN_SESSION",
    "DISPATCH_TERMINAL",
];

impl TestCore {
    /// Starts a core, or returns `None` (and says why) when no binary is set.
    pub fn start(test: &str) -> Option<TestCore> {
        let Some(bin) = std::env::var_os("DISPATCH_CORE_BIN")
            .map(PathBuf::from)
            .filter(|p| p.is_file())
        else {
            eprintln!("{test}: skipped, DISPATCH_CORE_BIN is not set to a core binary");
            return None;
        };
        // A short path: a Unix socket's path is limited to about 100 bytes.
        let home = tempfile::Builder::new()
            .prefix("dapp")
            .tempdir_in("/tmp")
            .expect("temp home");
        let n = NEXT.fetch_add(1, Ordering::SeqCst);
        let core = TestCore {
            bin,
            home,
            session: format!("t{}-{n}", std::process::id()),
        };
        let out = core.cli(&["project", "list", "--json"]);
        assert!(
            out.status.success(),
            "the core did not start: {}",
            String::from_utf8_lossy(&out.stderr)
        );
        Some(core)
    }

    /// Where this core keeps its state: `DISPATCH_CORE_HOME` for an app under test.
    pub fn core_home(&self) -> &Path {
        self.home.path()
    }

    pub fn paths(&self) -> CorePaths {
        CorePaths::new(self.home.path(), &self.session)
    }

    /// A new operator connection.
    pub fn client(&self) -> Client {
        Client::connect(&self.paths()).expect("connect to the test core")
    }

    /// Runs the core's CLI against this core, without the session a Dispatch run's
    /// shell carries: that core's token would be refused here.
    pub fn cli(&self, args: &[&str]) -> Output {
        let mut cmd = Command::new(&self.bin);
        for var in INHERITED {
            cmd.env_remove(var);
        }
        cmd.args(args)
            .env("DISPATCH_CORE_HOME", self.home.path())
            .env("DISPATCH_SESSION", &self.session)
            .output()
            .expect("run the core's CLI")
    }

    /// A folder under this core's home, made if missing.
    pub fn folder(&self, name: &str) -> PathBuf {
        let p = self.home.path().join("work").join(name);
        std::fs::create_dir_all(&p).expect("make a folder");
        p
    }
}

impl Drop for TestCore {
    fn drop(&mut self) {
        if let Ok(client) = Client::connect(&self.paths()) {
            let list = client
                .call("terminal.list", &json!({}))
                .unwrap_or(Value::Null);
            for t in list["terminals"].as_array().into_iter().flatten() {
                if t["state"] == "live" {
                    client
                        .call("terminal.kill", &json!({ "terminal": t["id"] }))
                        .ok();
                }
            }
            client.call("core.stop", &json!({})).ok();
        }
    }
}
