//! The control socket, `<app folder>/app.sock`: how `dispatch-app status`,
//! `run`, `key`, `check` and `shot` reach the running window. One JSON request
//! per line, one JSON answer per line: `{"ok": true, "result": …}` or
//! `{"ok": false, "error": "…"}`.

use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::time::Duration;

use futures::channel::mpsc::UnboundedSender;
use serde_json::{Value, json};

/// One request, with where its answer goes.
#[derive(Debug)]
pub struct Request {
    pub body: Value,
    pub reply: mpsc::Sender<Value>,
}

/// How long a request may wait for the window.
const ANSWER_WITHIN: Duration = Duration::from_secs(30);

/// Whether a window already answers on this socket.
pub fn reachable(socket: &Path) -> bool {
    UnixStream::connect(socket).is_ok()
}

/// Removes the socket file when the window's server goes.
#[derive(Debug)]
pub struct Server {
    socket: PathBuf,
}

impl Drop for Server {
    fn drop(&mut self) {
        std::fs::remove_file(&self.socket).ok();
    }
}

/// Listens on `socket`, handing each request to the window through `to_window`.
pub fn serve(socket: &Path, to_window: UnboundedSender<Request>) -> std::io::Result<Server> {
    std::fs::remove_file(socket).ok();
    let listener = UnixListener::bind(socket)?;
    std::thread::Builder::new()
        .name("control".into())
        .spawn(move || {
            for stream in listener.incoming().flatten() {
                let tx = to_window.clone();
                std::thread::spawn(move || connection(stream, &tx));
            }
        })?;
    Ok(Server {
        socket: socket.to_path_buf(),
    })
}

fn connection(stream: UnixStream, to_window: &UnboundedSender<Request>) {
    let Ok(mut writer) = stream.try_clone() else {
        return;
    };
    for line in BufReader::new(stream).lines() {
        let Ok(line) = line else { return };
        let answer = match serde_json::from_str::<Value>(&line) {
            Err(e) => json!({"ok": false, "error": format!("not JSON: {e}")}),
            Ok(body) => {
                let (reply, answer) = mpsc::channel();
                if to_window.unbounded_send(Request { body, reply }).is_err() {
                    json!({"ok": false, "error": "the window is gone"})
                } else {
                    answer.recv_timeout(ANSWER_WITHIN).unwrap_or_else(
                        |_| json!({"ok": false, "error": "the window did not answer in time"}),
                    )
                }
            }
        };
        let mut out = answer.to_string();
        out.push('\n');
        if writer.write_all(out.as_bytes()).is_err() {
            return;
        }
    }
}

/// Sends one request to the window at `socket` and returns its answer.
pub fn ask(socket: &Path, body: &Value) -> Result<Value, String> {
    let stream = UnixStream::connect(socket).map_err(|e| {
        format!(
            "no dispatch-app answers at {} ({e}); start it with `dispatch-app`",
            socket.display()
        )
    })?;
    stream
        .set_read_timeout(Some(ANSWER_WITHIN + Duration::from_secs(5)))
        .ok();
    let mut writer = stream.try_clone().map_err(|e| e.to_string())?;
    writer
        .write_all(format!("{body}\n").as_bytes())
        .map_err(|e| e.to_string())?;
    let mut line = String::new();
    BufReader::new(stream)
        .read_line(&mut line)
        .map_err(|e| e.to_string())?;
    let v: Value =
        serde_json::from_str(&line).map_err(|e| format!("the window answered badly: {e}"))?;
    if v["ok"] == true {
        Ok(v["result"].clone())
    } else {
        Err(v["error"].as_str().unwrap_or("failed").to_owned())
    }
}
