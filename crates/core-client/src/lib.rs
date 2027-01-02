//! A small blocking client for the Dispatch core's JSON-RPC API.
//!
//! Types, one function per method and the `METHODS` table are generated from
//! `schema/dispatch.openrpc.json` by `build.rs`. This file holds only the
//! transport: one Unix socket (`local`; a named pipe on Windows), or the pipe to another machine's core
//! (`place`), a reader thread that routes answers to their
//! callers and notifications (`event`, `heartbeat`, `missed`, a terminal's
//! output) to a channel the app drains.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};

pub mod home;
pub mod local;
#[cfg(windows)]
mod pipe;
pub mod place;

pub use place::Place;

include!(concat!(env!("OUT_DIR"), "/generated.rs"));

/// One method of the core, as the generated `METHODS` table lists it.
#[derive(Debug, Clone, Copy)]
pub struct MethodSpec {
    pub name: &'static str,
    pub summary: &'static str,
    pub params: &'static [ParamSpec],
}

/// One param of a core method.
#[derive(Debug, Clone, Copy)]
pub struct ParamSpec {
    pub name: &'static str,
    /// The JSON type: `string`, `integer`, `number`, `boolean`, `array`, `object` or `any`.
    pub ty: &'static str,
    pub required: bool,
    pub doc: &'static str,
}

/// The core method with this name, if there is one.
pub fn method(name: &str) -> Option<&'static MethodSpec> {
    METHODS.iter().find(|m| m.name == name)
}

/// What the core pushes on a connection without being asked.
#[derive(Debug, Clone, PartialEq)]
pub enum Notification {
    /// The next change after a subscribe: `kind` is the event's `type`, and
    /// `params` the whole notification (`seq`, `type`, `atMs` and its fields).
    Event {
        seq: u64,
        kind: String,
        params: Value,
    },
    Heartbeat {
        seq: u64,
    },
    /// The client fell behind; subscribe again for a fresh snapshot.
    Missed {
        seq: u64,
    },
    /// Anything else, such as `terminal.output` after `terminal.attach`.
    Other {
        method: String,
        params: Value,
    },
}

#[derive(Debug)]
pub enum CallError {
    Io(std::io::Error),
    Json(serde_json::Error),
    /// The core answered with a JSON-RPC error; `kind` is the stable word.
    Rpc {
        code: i64,
        message: String,
        kind: Option<String>,
        hint: Option<String>,
    },
    Closed,
    Timeout,
}

impl std::fmt::Display for CallError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            CallError::Io(e) => write!(f, "{e}"),
            CallError::Json(e) => write!(f, "bad JSON: {e}"),
            CallError::Rpc { message, hint, .. } => {
                write!(f, "{message}")?;
                if let Some(h) = hint {
                    let end = if message.ends_with(['.', '!', '?', ':']) {
                        ""
                    } else {
                        "."
                    };
                    write!(f, "{end} {h}")?;
                }
                Ok(())
            }
            CallError::Closed => write!(f, "the connection closed"),
            CallError::Timeout => write!(f, "no answer in time"),
        }
    }
}

impl std::error::Error for CallError {}

impl From<std::io::Error> for CallError {
    fn from(e: std::io::Error) -> Self {
        CallError::Io(e)
    }
}

impl From<serde_json::Error> for CallError {
    fn from(e: serde_json::Error) -> Self {
        CallError::Json(e)
    }
}

/// Where one session's core keeps its socket and operator token.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CorePaths {
    pub session: String,
    pub dir: PathBuf,
    pub socket: PathBuf,
    pub operator_token: PathBuf,
}

impl CorePaths {
    /// `$DISPATCH_CORE_HOME/$DISPATCH_SESSION/`, defaulting to
    /// `~/.local/share/dispatch/core/default/`, as the core itself reads them.
    pub fn from_env() -> CorePaths {
        let home = home::core_home(std::env::var_os("DISPATCH_CORE_HOME"), &home::data_root());
        let session = std::env::var("DISPATCH_SESSION").unwrap_or_else(|_| "default".into());
        CorePaths::new(&home, &session)
    }

    /// One line when this session's core state is still at the old default
    /// home and a core started now would start empty. `None` when
    /// `DISPATCH_CORE_HOME` is set: then the person chose the place.
    pub fn moved_notice(&self) -> Option<String> {
        if std::env::var_os("DISPATCH_CORE_HOME").is_some() {
            return None;
        }
        let old = home::old_core_home(&std::env::home_dir()?);
        home::core_notice(&old, self.dir.parent()?, &self.session)
    }

    pub fn new(home: &Path, session: &str) -> CorePaths {
        let dir = home.join(session);
        CorePaths {
            session: session.to_owned(),
            socket: dir.join("core.sock"),
            operator_token: dir.join("operator.token"),
            dir,
        }
    }
}

type Pending = Arc<Mutex<HashMap<u64, Sender<Result<Value, CallError>>>>>;

/// One connection to a core. Calls may come from any thread.
pub struct Client {
    writer: Mutex<Box<dyn Write + Send>>,
    /// The program carrying it, for a core on another machine; ended with
    /// the client.
    _program: Option<place::Program>,
    next_id: AtomicU64,
    pending: Pending,
    notifications: Mutex<Option<Receiver<Notification>>>,
    timeout: Duration,
}

impl std::fmt::Debug for Client {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Client").finish_non_exhaustive()
    }
}

impl Client {
    /// Connects to the core's socket and acts as the operator, with the token
    /// the core wrote beside it.
    pub fn connect(paths: &CorePaths) -> Result<Client, CallError> {
        let client = Client::connect_socket(&paths.socket)?;
        let token = std::fs::read_to_string(&paths.operator_token)?;
        client.call("core.auth", &json!({ "token": token.trim() }))?;
        Ok(client)
    }

    /// Connects to a socket without proving anything; most methods then refuse.
    pub fn connect_socket(path: &Path) -> Result<Client, CallError> {
        let stream = local::connect(path)?;
        let reader = stream.try_clone()?;
        Client::over(reader, stream, None)
    }

    /// A client whose messages go through `writer` and come from `reader`.
    fn over(
        reader: impl std::io::Read + Send + 'static,
        writer: impl Write + Send + 'static,
        program: Option<place::Program>,
    ) -> Result<Client, CallError> {
        let pending: Pending = Arc::default();
        let (tx, rx) = mpsc::channel();
        let routes = pending.clone();
        std::thread::Builder::new()
            .name("core-client-reader".into())
            .spawn(move || read_loop(reader, &routes, &tx))?;
        Ok(Client {
            writer: Mutex::new(Box::new(writer)),
            _program: program,
            next_id: AtomicU64::new(1),
            pending,
            notifications: Mutex::new(Some(rx)),
            timeout: Duration::from_secs(15),
        })
    }

    /// The notification stream. There is one per connection, so this returns it once.
    pub fn take_notifications(&self) -> Option<Receiver<Notification>> {
        self.notifications.lock().expect("lock").take()
    }

    /// Any method by name. The generated functions all go through here.
    pub fn call(&self, method: &str, params: &Value) -> Result<Value, CallError> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        self.pending.lock().expect("lock").insert(id, tx);
        let mut line = serde_json::to_vec(
            &json!({"jsonrpc": "2.0", "id": id, "method": method, "params": params}),
        )?;
        line.push(b'\n');
        let sent = {
            let mut writer = self.writer.lock().expect("lock");
            writer.write_all(&line).and_then(|()| writer.flush())
        };
        if let Err(e) = sent {
            self.pending.lock().expect("lock").remove(&id);
            return Err(e.into());
        }
        match rx.recv_timeout(wait_for(method, self.timeout)) {
            Ok(r) => r,
            Err(mpsc::RecvTimeoutError::Timeout) => {
                self.pending.lock().expect("lock").remove(&id);
                Err(CallError::Timeout)
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => Err(CallError::Closed),
        }
    }
}

/// How long to wait for `method`'s answer. Most answer at once; these answer
/// only when their work ends (a Linear import of a large workspace, setting
/// up a server), and report progress meanwhile, so the wait is long.
fn wait_for(method: &str, usual: Duration) -> Duration {
    const LONG: &[&str] = &[
        "linear.import",
        "linear.export",
        "linear.cutover",
        "integrate.sync",
        "cloud.add",
        "cloud.clone",
        "cloud.join",
        "project.move",
        "server.login.poll",
    ];
    if LONG.contains(&method) {
        usual.max(Duration::from_hours(4))
    } else {
        usual
    }
}

/// Reads one line per message until the socket closes, then fails every call
/// still waiting.
fn read_loop(stream: impl std::io::Read, pending: &Pending, notes: &Sender<Notification>) {
    for line in BufReader::new(stream).lines() {
        let Ok(line) = line else { break };
        let Ok(msg) = serde_json::from_str::<Value>(&line) else {
            continue;
        };
        if let Some(id) = msg.get("id").and_then(Value::as_u64) {
            let result = match msg.get("error") {
                Some(err) => Err(CallError::Rpc {
                    code: err["code"].as_i64().unwrap_or(0),
                    message: err["message"].as_str().unwrap_or("").to_owned(),
                    kind: err["data"]["kind"].as_str().map(str::to_owned),
                    hint: err["data"]["hint"].as_str().map(str::to_owned),
                }),
                None => Ok(msg.get("result").cloned().unwrap_or(Value::Null)),
            };
            if let Some(tx) = pending.lock().expect("lock").remove(&id) {
                // The caller may have timed out and gone; nothing to tell it.
                tx.send(result).ok();
            }
            continue;
        }
        let Some(note) = notification(&msg) else {
            continue;
        };
        // Nobody listening is fine: calls on this connection still get answers.
        notes.send(note).ok();
    }
    for (_, tx) in pending.lock().expect("lock").drain() {
        tx.send(Err(CallError::Closed)).ok();
    }
}

/// Turns a JSON-RPC notification into a `Notification`.
fn notification(msg: &Value) -> Option<Notification> {
    let method = msg["method"].as_str()?;
    let params = msg.get("params").cloned().unwrap_or(Value::Null);
    let seq = params["seq"].as_u64().unwrap_or(0);
    Some(match method {
        "event" => Notification::Event {
            seq,
            kind: params["type"].as_str().unwrap_or("").to_owned(),
            params,
        },
        "heartbeat" => Notification::Heartbeat { seq },
        "missed" => Notification::Missed { seq },
        other => Notification::Other {
            method: other.to_owned(),
            params,
        },
    })
}

#[cfg(test)]
mod tests {

    #[test]
    fn a_long_import_waits_longer_than_an_ordinary_call() {
        let usual = Duration::from_secs(15);
        assert_eq!(wait_for("task.list", usual), usual);
        assert!(wait_for("linear.import", usual) >= Duration::from_hours(1));
        assert!(wait_for("integrate.sync", usual) >= Duration::from_hours(1));
    }
    use super::*;

    #[test]
    fn every_schema_method_is_in_the_table_once() {
        let schema: Value =
            serde_json::from_str(include_str!("../../../schema/dispatch.openrpc.json")).unwrap();
        let names: Vec<&str> = schema["methods"]
            .as_array()
            .unwrap()
            .iter()
            .map(|m| m["name"].as_str().unwrap())
            .collect();
        assert_eq!(names.len(), METHODS.len());
        for n in names {
            assert!(method(n).is_some(), "{n} is missing from METHODS");
        }
        let get = method("task.get").unwrap();
        assert!(
            get.params
                .iter()
                .any(|p| p.name == "project" && p.required && p.ty == "string")
        );
    }

    #[test]
    fn notifications_are_sorted_by_method() {
        let ev =
            notification(&json!({"method": "event", "params": {"seq": 3, "type": "task.created"}}));
        assert!(
            matches!(ev, Some(Notification::Event { seq: 3, ref kind, .. }) if kind == "task.created")
        );
        let out = notification(&json!({"method": "terminal.output", "params": {"attach": "a1"}}));
        assert!(
            matches!(out, Some(Notification::Other { ref method, .. }) if method == "terminal.output")
        );
        assert_eq!(
            notification(&json!({"method": "missed", "params": {"seq": 9}})),
            Some(Notification::Missed { seq: 9 })
        );
        assert_eq!(notification(&json!({"id": 1})), None);
    }

    #[test]
    fn generated_params_leave_out_what_was_not_given() {
        let p = TaskListParams {
            project: "app".into(),
            ..Default::default()
        };
        assert_eq!(serde_json::to_value(&p).unwrap(), json!({"project": "app"}));
    }
}
