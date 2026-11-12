//! A stand-in for the core's sessions until phase 3 lands.
//!
//! Speaks the core's protocol on its own socket: JSON-RPC 2.0, one message per
//! line, `events.subscribe` answering with a snapshot and `seq`, then `event`
//! notifications in `seq` order and `heartbeat` when quiet. The snapshot has
//! `sessions`; events are `session.updated` with the whole session. Fifteen
//! sessions by default, each changing every `STUB_INTERVAL_MS` (default 100).
//!
//! Usage: stub-core <socket-path> [sessions]

use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::{Value, json};

const STATUSES: [&str; 4] = ["working", "blocked", "idle", "done"];
const AGENTS: [&str; 3] = ["claude", "codex", "shell"];

struct State {
    seq: u64,
    sessions: Vec<Value>,
    subscribers: Vec<UnixStream>,
}

fn now_ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_millis() as u64
}

fn main() {
    let mut args = std::env::args().skip(1);
    let path = args.next().expect("usage: stub-core <socket> [sessions]");
    let count: usize = args.next().and_then(|s| s.parse().ok()).unwrap_or(15);
    let interval: u64 = std::env::var("STUB_INTERVAL_MS").ok().and_then(|s| s.parse().ok()).unwrap_or(100);
    let _ = std::fs::remove_file(&path);
    let listener = UnixListener::bind(&path).expect("bind");
    let sessions = (0..count)
        .map(|i| {
            json!({
                "id": format!("s-{i:02}"),
                "label": format!("session {i:02}"),
                "agent": AGENTS[i % AGENTS.len()],
                "status": STATUSES[i % STATUSES.len()],
                "turns": 0,
                "costUsd": 0.0,
                "lastLine": "starting",
                "updatedAtMs": now_ms(),
            })
        })
        .collect();
    let state = Arc::new(Mutex::new(State { seq: 0, sessions, subscribers: vec![] }));
    eprintln!("stub-core: {count} sessions on {path}, every {interval} ms each");

    let s = state.clone();
    std::thread::spawn(move || tick(s, interval));
    for conn in listener.incoming().flatten() {
        let s = state.clone();
        std::thread::spawn(move || serve(conn, s));
    }
}

/// Every interval, every session takes one turn: new line, maybe a new status.
fn tick(state: Arc<Mutex<State>>, interval: u64) {
    let mut n: u64 = 0;
    loop {
        std::thread::sleep(Duration::from_millis(interval));
        n += 1;
        let mut st = state.lock().unwrap();
        let mut lines = Vec::new();
        for i in 0..st.sessions.len() {
            let s = &mut st.sessions[i];
            s["turns"] = json!(n);
            s["costUsd"] = json!((n as f64) * 0.0013 * ((i % 5) as f64 + 1.0));
            s["lastLine"] = json!(format!("turn {n}: editing src/file_{}.rs", (n as usize + i) % 40));
            if (n as usize * 7 + i * 13) % 23 == 0 {
                s["status"] = json!(STATUSES[(n as usize + i * 3) % STATUSES.len()]);
            }
            s["updatedAtMs"] = json!(now_ms());
            let session = s.clone();
            st.seq += 1;
            let seq = st.seq;
            lines.push(line(&json!({"jsonrpc":"2.0","method":"event","params":{"seq":seq,"type":"session.updated","atMs":now_ms(),"session":session}})));
        }
        let batch: Vec<u8> = lines.concat();
        st.subscribers.retain_mut(|c| c.write_all(&batch).is_ok());
    }
}

fn line(v: &Value) -> Vec<u8> {
    let mut b = serde_json::to_vec(v).unwrap();
    b.push(b'\n');
    b
}

fn serve(conn: UnixStream, state: Arc<Mutex<State>>) {
    let mut out = conn.try_clone().unwrap();
    for l in BufReader::new(conn.try_clone().unwrap()).lines() {
        let Ok(l) = l else { return };
        let Ok(req) = serde_json::from_str::<Value>(&l) else { continue };
        let id = req["id"].clone();
        let mut st = state.lock().unwrap();
        let reply = match req["method"].as_str() {
            Some("events.subscribe") => {
                let r = json!({"jsonrpc":"2.0","id":id,"result":{"seq":st.seq,"projects":[],"sessions":st.sessions}});
                // Answer and register under the same lock so no event slips between them.
                if out.write_all(&line(&r)).is_ok() {
                    st.subscribers.push(out.try_clone().unwrap());
                }
                continue;
            }
            Some("core.status") => json!({"jsonrpc":"2.0","id":id,"result":{"name":"stub-core","version":"0","session":"stub","pid":std::process::id(),"startedAtMs":0,"seq":st.seq}}),
            Some(m) => json!({"jsonrpc":"2.0","id":id,"error":{"code":-32601,"message":format!("no method `{m}`"),"data":{"kind":"method_not_found","hint":"The stub serves events.subscribe and core.status."}}}),
            None => continue,
        };
        drop(st);
        if out.write_all(&line(&reply)).is_err() {
            return;
        }
    }
}
