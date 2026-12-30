//! Follows the core on a background thread: find it, connect, subscribe, and
//! hand the snapshot and each event to the app as messages. When the core goes
//! away, or there is none, it says so and looks again every few seconds, so
//! the window is useful before a core exists and picks one up when it appears.
//!
//! The app owns the `Mirror` and applies events itself, so this file is
//! transport only.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::RecvTimeoutError;
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use core_client::{Client, CorePaths, Notification, Place};
use serde_json::{Value, json};

use crate::find;

/// Where the app stands with its core. Mods read it as JSON (`state` and the rest).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum CoreState {
    /// Looking for a running core.
    Looking,
    /// None ran; starting the installed one.
    #[serde(rename_all = "camelCase")]
    Starting { bin: String },
    #[serde(rename_all = "camelCase")]
    Connected {
        session: String,
        version: String,
        socket: String,
        /// The machine it runs on, when that is not this one.
        #[serde(skip_serializing_if = "Option::is_none")]
        machine: Option<String>,
    },
    /// No core runs and none is installed where we looked.
    #[serde(rename_all = "camelCase")]
    Missing {
        looked: Vec<String>,
        install: String,
    },
    /// A core was found but cannot be used right now. On another machine
    /// (`machine`) it may well be working: only the way there is down.
    #[serde(rename_all = "camelCase")]
    Down {
        error: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        machine: Option<String>,
    },
}

/// What the feed tells the app.
#[derive(Debug, Clone, PartialEq)]
pub enum FeedMsg {
    State(CoreState),
    /// A fresh `events.subscribe` answer: replace the mirror.
    Snapshot(Value),
    Event {
        seq: u64,
        kind: String,
        params: Value,
    },
    /// The Overseer, read whole (`overseer::read`): replace the model's.
    Overseer(Value),
    /// A `run.log` answer for a run a mod follows: replace that run's log.
    RunLog {
        run: String,
        log: Value,
    },
    /// A `run.entry` notification (`{run, entry}`): one more entry.
    RunEntry(Value),
}

/// What the app can ask of a running feed.
#[derive(Debug, Clone, Default)]
pub struct FeedHandle {
    /// The connection calls go through, while one is open.
    client: Arc<Mutex<Option<Arc<Client>>>>,
    resubscribe: Arc<AtomicBool>,
    look_now: Arc<AtomicBool>,
    reread_overseer: Arc<AtomicBool>,
    /// The runs whose logs mods asked for, with how many ask. Each is read
    /// with `run.log` on every connection, and its new entries then stream on it.
    follow: Arc<Mutex<BTreeMap<String, usize>>>,
}

impl FeedHandle {
    /// The open connection, for calls. `None` while there is no core.
    pub fn client(&self) -> Option<Arc<Client>> {
        self.client.lock().expect("lock").clone()
    }

    /// Takes a fresh snapshot, as after a gap in the events.
    pub fn resubscribe(&self) {
        self.resubscribe.store(true, Ordering::SeqCst);
    }

    /// Reads the Overseer again soon, as after answering something that
    /// waited: not every answer sends an event.
    pub fn reread_overseer(&self) {
        self.reread_overseer.store(true, Ordering::SeqCst);
    }

    /// Follows a run's log from now on: read soon, then streamed. Each call
    /// is one follower; `unfollow_run` ends it.
    pub fn follow_run(&self, run: &str) {
        *self
            .follow
            .lock()
            .expect("lock")
            .entry(run.to_owned())
            .or_default() += 1;
    }

    /// Ends one follower of a run's log. Once none is left the app stops
    /// telling the webview about it, and a new connection no longer reads it.
    /// The core streams it on until the connection closes: it has no way to stop one.
    pub fn unfollow_run(&self, run: &str) {
        let mut follow = self.follow.lock().expect("lock");
        if let Some(n) = follow.get_mut(run) {
            *n -= 1;
            if *n == 0 {
                follow.remove(run);
            }
        }
    }

    /// Whether anyone follows a run's log now.
    pub fn follows(&self, run: &str) -> bool {
        self.follow.lock().expect("lock").contains_key(run)
    }

    /// Looks for a core now instead of at the next retry.
    pub fn look_now(&self) {
        self.look_now.store(true, Ordering::SeqCst);
    }
}

/// How often the feed looks again for a core that is missing or down.
const RETRY: Duration = Duration::from_secs(2);

/// The same for one on another machine, where each look starts a program.
const RETRY_FAR: Duration = Duration::from_secs(5);

/// A core says something at least every 15 s (`heartbeat`). One on another
/// machine that has not for this long is out of reach, whatever the
/// connection still says: this machine slept, or changed networks.
const SILENT: Duration = Duration::from_secs(45);

/// While events keep coming, the Overseer is read again at most this often;
/// otherwise as soon as they pause.
const REREAD_EVERY: Duration = Duration::from_millis(500);

/// Starts following this machine's core. `send` returns false once nobody
/// listens, which ends the thread.
pub fn follow(
    paths: CorePaths,
    candidates: Vec<PathBuf>,
    send: impl Fn(FeedMsg) -> bool + Send + 'static,
) -> (FeedHandle, JoinHandle<()>) {
    follow_at(Place::Here(paths), candidates, send)
}

/// Starts following the core at `place`. `candidates` are this machine's
/// core programs, to start one here when none runs.
pub fn follow_at(
    place: Place,
    candidates: Vec<PathBuf>,
    send: impl Fn(FeedMsg) -> bool + Send + 'static,
) -> (FeedHandle, JoinHandle<()>) {
    let handle = FeedHandle::default();
    let h = handle.clone();
    let thread = std::thread::Builder::new()
        .name("core-feed".into())
        .spawn(move || run(&place, &candidates, &h, &send))
        .expect("spawn the feed thread");
    (handle, thread)
}

fn run(place: &Place, candidates: &[PathBuf], handle: &FeedHandle, send: &dyn Fn(FeedMsg) -> bool) {
    // Every state is sent, repeats included: a failed send is how the feed
    // learns that the app has gone, and the app ignores a state it has.
    let mut say = |state: CoreState| -> bool { send(FeedMsg::State(state)) };
    if !say(CoreState::Looking) {
        return;
    }
    let machine = place.machine().map(str::to_owned);
    let retry = if machine.is_some() { RETRY_FAR } else { RETRY };
    loop {
        let found = match place {
            Place::Here(paths) => connect(paths, candidates, &mut say),
            Place::On { .. } => place.connect().map_err(|e| CoreState::Down {
                error: e.to_string(),
                machine: machine.clone(),
            }),
        };
        let client = match found {
            Ok(c) => c,
            Err(state) => {
                if !say(state) {
                    return;
                }
                wait(handle, retry);
                continue;
            }
        };
        let status = client
            .call("core.status", &json!({}))
            .unwrap_or(Value::Null);
        let connected = CoreState::Connected {
            session: status["session"].as_str().unwrap_or("").to_owned(),
            version: status["version"].as_str().unwrap_or("").to_owned(),
            socket: match place {
                Place::Here(paths) => paths.socket.display().to_string(),
                Place::On { .. } => String::new(),
            },
            machine: machine.clone(),
        };
        let client = Arc::new(client);
        *handle.client.lock().expect("lock") = Some(client.clone());
        if !say(connected) {
            return;
        }
        // The runs read with `run.log` on this connection. Their entries
        // stream until it closes, resubscribes included, so each is read once.
        let mut following = BTreeSet::new();
        let silent = machine.is_some().then_some(SILENT);
        let why = stream(&client, handle, send, &mut following, silent);
        *handle.client.lock().expect("lock") = None;
        match why {
            Ended::Listener => return,
            Ended::Resubscribe => {}
            Ended::Closed(error) => {
                let machine = machine.clone();
                if !say(CoreState::Down { error, machine }) {
                    return;
                }
                wait(handle, retry);
            }
        }
    }
}

/// Connects to the running core, starting the installed one if none runs.
fn connect(
    paths: &CorePaths,
    candidates: &[PathBuf],
    say: &mut dyn FnMut(CoreState) -> bool,
) -> Result<Client, CoreState> {
    if paths.socket.exists() {
        match Client::connect(paths) {
            Ok(c) => return Ok(c),
            Err(e) if find::installed(candidates).is_none() => {
                return Err(down(&e));
            }
            Err(_) => {}
        }
    }
    let Some(bin) = find::installed(candidates) else {
        return Err(CoreState::Missing {
            looked: candidates.iter().map(|p| p.display().to_string()).collect(),
            install: find::INSTALL_HINT.to_owned(),
        });
    };
    say(CoreState::Starting {
        bin: bin.display().to_string(),
    });
    find::start(&bin, paths).map_err(|e| down(&e))?;
    Client::connect(paths).map_err(|e| down(&e))
}

/// This machine's core cannot be used, and why.
fn down(why: &dyn std::fmt::Display) -> CoreState {
    CoreState::Down {
        error: why.to_string(),
        machine: None,
    }
}

enum Ended {
    Listener,
    Resubscribe,
    Closed(String),
}

/// Subscribes and forwards until the connection closes, the app asks for a
/// fresh snapshot, nothing was heard for `silent`, or nobody listens. The
/// Overseer is read after the snapshot and again after events that may
/// change it.
fn stream(
    client: &Client,
    handle: &FeedHandle,
    send: &dyn Fn(FeedMsg) -> bool,
    following: &mut BTreeSet<String>,
    silent: Option<Duration>,
) -> Ended {
    let Some(notes) = client.take_notifications() else {
        return Ended::Closed("the connection has no notification stream".into());
    };
    let snapshot = match client.call("events.subscribe", &json!({})) {
        Ok(s) => s,
        Err(e) => return Ended::Closed(e.to_string()),
    };
    if !send(FeedMsg::Snapshot(snapshot)) {
        return Ended::Listener;
    }
    let mut stale = true;
    let mut quiet = true;
    let mut marks = crate::overseer::RunMarks::default();
    let mut read_at = Instant::now();
    let mut heard_at = Instant::now();
    loop {
        if silent.is_some_and(|s| heard_at.elapsed() >= s) {
            return Ended::Closed("nothing heard from it for a while".into());
        }
        if handle.resubscribe.swap(false, Ordering::SeqCst) {
            return Ended::Resubscribe;
        }
        stale |= handle.reread_overseer.swap(false, Ordering::SeqCst);
        if stale && (quiet || read_at.elapsed() >= REREAD_EVERY) {
            let read = crate::overseer::read(|m| client.call(m, &json!({})).ok());
            if !send(FeedMsg::Overseer(read)) {
                return Ended::Listener;
            }
            (stale, read_at) = (false, Instant::now());
        }
        let wanted: Vec<String> = handle
            .follow
            .lock()
            .expect("lock")
            .keys()
            .filter(|r| !following.contains(*r))
            .cloned()
            .collect();
        for run in wanted {
            following.insert(run.clone());
            // A run the core does not know is followed anyway: nothing streams.
            let log = client
                .call("run.log", &json!({ "run": run }))
                .unwrap_or_else(|e| json!({ "entries": [], "error": e.to_string() }));
            if !send(FeedMsg::RunLog { run, log }) {
                return Ended::Listener;
            }
        }
        let wait = Duration::from_millis(if stale { 50 } else { 250 });
        let note = notes.recv_timeout(wait);
        if note.is_ok() {
            heard_at = Instant::now();
        }
        match note {
            Ok(Notification::Event { seq, kind, params }) => {
                quiet = false;
                stale |= crate::overseer::rereads(&kind, &params, &mut marks);
                let reset = kind == "board.reset";
                if !send(FeedMsg::Event { seq, kind, params }) {
                    return Ended::Listener;
                }
                if reset {
                    return Ended::Resubscribe;
                }
            }
            Ok(Notification::Missed { .. }) => return Ended::Resubscribe,
            Ok(Notification::Other { method, params }) if method == "run.entry" => {
                if !send(FeedMsg::RunEntry(params)) {
                    return Ended::Listener;
                }
            }
            Err(RecvTimeoutError::Timeout) => quiet = true,
            Ok(_) => {}
            Err(RecvTimeoutError::Disconnected) => {
                return Ended::Closed("the core closed the connection".into());
            }
        }
    }
}

/// Waits before looking again, or less when the app asks to look now.
fn wait(handle: &FeedHandle, retry: Duration) {
    let step = Duration::from_millis(100);
    let mut waited = Duration::ZERO;
    while waited < retry {
        if handle.look_now.swap(false, Ordering::SeqCst) {
            break;
        }
        std::thread::sleep(step);
        waited += step;
    }
}
