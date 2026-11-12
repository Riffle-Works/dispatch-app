//! Follows a core (or the stub) on a background thread and hands what it
//! hears to the window as messages. The window owns the `Mirror` and applies
//! events itself, so this file is transport only.

use std::path::PathBuf;

use core_client::{Client, Event, Mirror, Notification};
use futures::channel::mpsc::UnboundedSender;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    Core,
    Stub,
}

pub enum Msg {
    Snapshot(Source, Mirror),
    Event(Source, u64, Event),
    Down(Source, String),
}

pub enum Connect {
    /// The real core, started with this binary if it is not running.
    Start(PathBuf),
    /// A socket that must already be listening (the stub).
    Socket(PathBuf),
}

/// Subscribes and forwards; on `missed` it subscribes again for a fresh snapshot.
pub fn follow(source: Source, how: Connect, tx: UnboundedSender<Msg>) {
    std::thread::spawn(move || {
        let client = match &how {
            Connect::Start(bin) => Client::connect_or_start(bin),
            Connect::Socket(path) => Client::connect(path),
        };
        let client = match client {
            Ok(c) => c,
            Err(e) => return drop(tx.unbounded_send(Msg::Down(source, e.to_string()))),
        };
        let notes = client.take_notifications().unwrap();
        loop {
            match client.call("events.subscribe", serde_json::json!({})).map(Mirror::from_value) {
                Ok(Ok(m)) => {
                    if tx.unbounded_send(Msg::Snapshot(source, m)).is_err() {
                        return;
                    }
                }
                Ok(Err(e)) => return drop(tx.unbounded_send(Msg::Down(source, e.to_string()))),
                Err(e) => return drop(tx.unbounded_send(Msg::Down(source, e.to_string()))),
            }
            for n in notes.iter() {
                match n {
                    Notification::Event { seq, event } => {
                        if tx.unbounded_send(Msg::Event(source, seq, event)).is_err() {
                            return;
                        }
                    }
                    Notification::Heartbeat { .. } => {}
                    Notification::Missed { .. } => break,
                }
            }
            if notes.try_recv().is_err() && tx.is_closed() {
                return;
            }
        }
    });
}
