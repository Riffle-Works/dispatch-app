//! Which core the window works with: the one on this machine, or one on
//! another of the person's machines, so work goes on with this one closed.
//!
//! The other machine is reached by `dispatch-core connect --on <machine>`,
//! run here: this machine's core knows how (SSH, or `railway ssh`), so the
//! window holds a name and no address, key or token. Its stdin and stdout
//! carry the same API as the socket, already signed in.

use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};

use crate::{CallError, Client, CorePaths};

/// How long another machine's core may take to answer first: it may have to
/// start, and the way there to be made.
const FIRST_ANSWER: Duration = Duration::from_secs(40);

/// How many of the program's last words are kept, to say why it failed.
const WORDS_KEPT: usize = 5;

/// Which core to connect to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Place {
    /// The core on this machine.
    Here(CorePaths),
    /// The core on `machine`, as this machine's core names it.
    On {
        machine: String,
        /// This machine's core program and paths, which know the way.
        bin: PathBuf,
        paths: CorePaths,
    },
}

impl Place {
    /// The other machine's name, if it is one.
    pub fn machine(&self) -> Option<&str> {
        match self {
            Place::Here(_) => None,
            Place::On { machine, .. } => Some(machine),
        }
    }

    /// Connects, ready for calls as the operator.
    pub fn connect(&self) -> Result<Client, CallError> {
        match self {
            Place::Here(paths) => Client::connect(paths),
            Place::On {
                machine,
                bin,
                paths,
            } => connect_on(machine, bin, paths),
        }
    }
}

/// The program that carries a connection. Ended when the client is dropped.
pub(crate) struct Program {
    child: Child,
}

impl Drop for Program {
    fn drop(&mut self) {
        self.child.kill().ok();
        self.child.wait().ok();
    }
}

fn connect_on(
    machine: &str,
    bin: &std::path::Path,
    paths: &CorePaths,
) -> Result<Client, CallError> {
    let home = paths.dir.parent().unwrap_or(std::path::Path::new("/"));
    let mut child = crate::local::quiet(&mut Command::new(bin))
        .args(["connect", "--on", machine])
        .env("DISPATCH_CORE_HOME", home)
        .env("DISPATCH_SESSION", &paths.session)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;
    let words = Arc::new(Mutex::new(Vec::new()));
    let hearing = child.stderr.take().map(|stderr| {
        let words = words.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                let mut words = words.lock().expect("lock");
                if !line.trim().is_empty() {
                    words.push(line);
                }
                if words.len() > WORDS_KEPT {
                    words.remove(0);
                }
            }
        })
    });
    let (Some(stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
        return Err(CallError::Closed);
    };
    let mut client = Client::over(stdout, stdin, Some(Program { child }))?;
    let usual = client.timeout;
    client.timeout = FIRST_ANSWER;
    // The connection works once something answers on it.
    match client.call("core.status", &json!({})) {
        Ok(_) => {
            client.timeout = usual;
            Ok(client)
        }
        Err(CallError::Closed | CallError::Io(_)) => {
            drop(client);
            if let Some(hearing) = hearing {
                hearing.join().ok();
            }
            let why = said(&words.lock().expect("lock"));
            Err(CallError::Io(std::io::Error::other(why)))
        }
        Err(e) => Err(e),
    }
}

/// Why the program gave up, from its last words: the core's own refusal when
/// that is what it is (JSON, as it prints one to a pipe), else its last line.
fn said(words: &[String]) -> String {
    let Some(last) = words.last() else {
        return "the connection closed before it answered".into();
    };
    let refusal: Value = serde_json::from_str(last).unwrap_or(Value::Null);
    let error = refusal.get("error").unwrap_or(&refusal);
    match error["message"].as_str() {
        Some(message) => message.to_owned(),
        None => last.trim().to_owned(),
    }
}

#[cfg(all(test, unix))]
mod tests {
    use std::os::unix::fs::PermissionsExt;

    use super::*;

    /// A stand-in for `dispatch-core`: `script` runs as `connect --on box`.
    fn on(script: &str) -> (tempfile::TempDir, Place) {
        let dir = tempfile::tempdir().unwrap();
        let bin = dir.path().join("dispatch-core");
        std::fs::write(&bin, format!("#!/bin/sh\n{script}\n")).unwrap();
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
        let place = Place::On {
            machine: "box".into(),
            bin,
            paths: CorePaths::new(dir.path(), "work"),
        };
        (dir, place)
    }

    #[test]
    fn another_machines_core_answers_over_the_programs_pipe() {
        // Answers every call with how it was started; a banner comes first.
        let (dir, place) = on("echo 'Welcome to box'\n\
             while read -r line; do id=$(echo \"$line\" | sed 's/.*\"id\":\\([0-9]*\\).*/\\1/')\n\
             echo \"{\\\"id\\\":$id,\\\"result\\\":{\\\"args\\\":\\\"$*\\\",\\\"session\\\":\\\"$DISPATCH_SESSION\\\"}}\"; done");
        let client = place.connect().unwrap();
        let answer = client.call("anything", &json!({})).unwrap();
        assert_eq!(
            answer,
            json!({ "args": "connect --on box", "session": "work" })
        );
        assert_eq!(place.machine(), Some("box"));
        assert_eq!(Place::Here(CorePaths::new(dir.path(), "x")).machine(), None);
    }

    #[test]
    fn a_way_there_that_fails_says_why_in_its_own_words() {
        let (_dir, place) = on("echo 'me@box: Permission denied (publickey).' >&2; exit 255");
        let err = place.connect().unwrap_err();
        assert_eq!(err.to_string(), "me@box: Permission denied (publickey).");
        // This machine's core refusing (no such machine) prints JSON.
        let (_dir, place) =
            on(r#"echo '{"error":{"kind":"not_found","message":"no machine `box`"}}' >&2; exit 4"#);
        assert_eq!(place.connect().unwrap_err().to_string(), "no machine `box`");
        let (_dir, place) = on("exit 0");
        let err = place.connect().unwrap_err().to_string();
        assert!(err.contains("closed before it answered"), "{err}");
    }

    #[test]
    fn the_program_ends_with_its_client() {
        let (dir, place) = on("echo $$ > \"$DISPATCH_CORE_HOME/pid\"\n\
             read -r line; echo '{\"id\":1,\"result\":{}}'; exec sleep 60");
        let client = place.connect().unwrap();
        let pid = std::fs::read_to_string(dir.path().join("pid")).unwrap();
        let alive = || {
            Command::new("/bin/kill")
                .args(["-0", pid.trim()])
                .stderr(Stdio::null())
                .status()
                .unwrap()
                .success()
        };
        assert!(alive());
        drop(client);
        assert!(!alive());
    }
}
