//! A small blocking client for the Dispatch core's JSON-RPC API.
//!
//! Types and one function per method are generated from
//! `schema/dispatch.openrpc.json` by `build.rs`. This file holds only the
//! transport: one Unix socket, one reader thread that routes responses to
//! their callers and notifications (`event`, `heartbeat`, `missed`) to a
//! channel the app drains.

mod mirror;

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};

pub use mirror::{Mirror, MirrorError, Session};

include!(concat!(env!("OUT_DIR"), "/generated.rs"));

/// What the core pushes on a connection after `events.subscribe`.
#[derive(Debug, Clone)]
pub enum Notification {
    Event { seq: u64, event: Event },
    Heartbeat { seq: u64 },
    /// The client fell behind; subscribe again for a fresh snapshot.
    Missed { seq: u64 },
}

#[derive(Debug)]
pub enum CallError {
    Io(std::io::Error),
    Json(serde_json::Error),
    /// The core answered with a JSON-RPC error; `kind` is the stable word.
    Rpc { code: i64, message: String, kind: Option<String>, hint: Option<String> },
    Closed,
    Timeout,
}

impl std::fmt::Display for CallError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            CallError::Io(e) => write!(f, "io: {e}"),
            CallError::Json(e) => write!(f, "json: {e}"),
            CallError::Rpc { message, kind, hint, .. } => {
                write!(f, "{} ({})", message, kind.as_deref().unwrap_or("?"))?;
                if let Some(h) = hint {
                    write!(f, " {h}")?;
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

type Pending = Arc<Mutex<HashMap<u64, Sender<Result<Value, CallError>>>>>;

pub struct Client {
    writer: Mutex<UnixStream>,
    next_id: AtomicU64,
    pending: Pending,
    notifications: Mutex<Option<Receiver<Notification>>>,
}

/// Where the core for this `DISPATCH_SESSION` listens, honouring `DISPATCH_CORE_HOME`.
pub fn socket_path() -> PathBuf {
    let home = std::env::var_os("DISPATCH_CORE_HOME").map(PathBuf::from).unwrap_or_else(|| {
        PathBuf::from(std::env::var_os("HOME").unwrap_or_default()).join(".dispatch/core")
    });
    let session = std::env::var("DISPATCH_SESSION").unwrap_or_else(|_| "default".into());
    home.join(session).join("core.sock")
}

impl Client {
    /// Connects to the socket, starting the core with `core_bin project list` if none answers (`core status` only reports, it does not start one).
    pub fn connect_or_start(core_bin: &Path) -> Result<Self, CallError> {
        let path = socket_path();
        if let Ok(c) = Self::connect(&path) {
            return Ok(c);
        }
        let status = std::process::Command::new(core_bin)
            .args(["project", "list", "--json"])
            .stdout(std::process::Stdio::null())
            .status()?;
        if !status.success() {
            return Err(CallError::Io(std::io::Error::other(format!("{} core status: {status}", core_bin.display()))));
        }
        Self::connect(&path)
    }

    pub fn connect(path: &Path) -> Result<Self, CallError> {
        let stream = UnixStream::connect(path)?;
        let reader = stream.try_clone()?;
        let pending: Pending = Arc::default();
        let (tx, rx) = mpsc::channel();
        let p = pending.clone();
        std::thread::Builder::new()
            .name("core-client-reader".into())
            .spawn(move || read_loop(reader, p, tx))?;
        Ok(Client {
            writer: Mutex::new(stream),
            next_id: AtomicU64::new(1),
            pending,
            notifications: Mutex::new(Some(rx)),
        })
    }

    /// The notification stream. There is one per connection, so this returns it once.
    pub fn take_notifications(&self) -> Option<Receiver<Notification>> {
        self.notifications.lock().unwrap().take()
    }

    /// Any method by name. The generated functions all go through here.
    pub fn call(&self, method: &str, params: Value) -> Result<Value, CallError> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        self.pending.lock().unwrap().insert(id, tx);
        let mut line = serde_json::to_vec(&json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}))?;
        line.push(b'\n');
        self.writer.lock().unwrap().write_all(&line)?;
        match rx.recv_timeout(Duration::from_secs(10)) {
            Ok(r) => r,
            Err(mpsc::RecvTimeoutError::Timeout) => Err(CallError::Timeout),
            Err(_) => Err(CallError::Closed),
        }
    }
}

fn read_loop(stream: UnixStream, pending: Pending, notes: Sender<Notification>) {
    for line in BufReader::new(stream).lines() {
        let Ok(line) = line else { break };
        let Ok(msg) = serde_json::from_str::<Value>(&line) else { continue };
        if let Some(id) = msg.get("id").and_then(Value::as_u64) {
            let result = if let Some(err) = msg.get("error") {
                Err(CallError::Rpc {
                    code: err["code"].as_i64().unwrap_or(0),
                    message: err["message"].as_str().unwrap_or("").to_owned(),
                    kind: err["data"]["kind"].as_str().map(str::to_owned),
                    hint: err["data"]["hint"].as_str().map(str::to_owned),
                })
            } else {
                Ok(msg.get("result").cloned().unwrap_or(Value::Null))
            };
            if let Some(tx) = pending.lock().unwrap().remove(&id) {
                let _ = tx.send(result);
            }
            continue;
        }
        let params = &msg["params"];
        let seq = params["seq"].as_u64().unwrap_or(0);
        let note = match msg["method"].as_str() {
            Some("event") => match Event::parse(params) {
                Ok((seq, event)) => Notification::Event { seq, event },
                Err(_) => continue,
            },
            Some("heartbeat") => Notification::Heartbeat { seq },
            Some("missed") => Notification::Missed { seq },
            _ => continue,
        };
        if notes.send(note).is_err() {
            // Nobody listens any more; keep answering calls.
        }
    }
    for (_, tx) in pending.lock().unwrap().drain() {
        let _ = tx.send(Err(CallError::Closed));
    }
}
