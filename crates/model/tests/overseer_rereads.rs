//! While the Overseer writes, the feed does not read its conversation again,
//! and the model still ends up holding what the core holds: after an answer,
//! a missed event, a lost connection, and events that come out of order.
//!
//! The core here is a stand-in on a socket, so the test decides what is sent,
//! lost or late, and counts what is read.

use std::io::{BufRead, BufReader, Write};
use std::net::Shutdown;
use std::os::unix::net::{UnixListener, UnixStream};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use core_client::CorePaths;
use model::{FeedHandle, FeedMsg, Mirror};
use serde_json::{Value, json};

#[derive(Default)]
struct Held {
    seq: u64,
    state: String,
    lines: Vec<Value>,
    subscribed: Option<UnixStream>,
    /// How often the whole conversation was read, and how often subscribed.
    reads: usize,
    subscribes: usize,
}

impl Held {
    fn conversation(&self) -> Value {
        json!({"id": "o-1", "state": self.state})
    }

    fn answer(&mut self, method: &str, from: &UnixStream) -> Value {
        match method {
            "events.subscribe" => {
                self.subscribes += 1;
                self.subscribed = Some(from.try_clone().unwrap());
                json!({"seq": self.seq})
            }
            "overseer.conversation" => {
                self.reads += 1;
                json!({"conversation": self.conversation(), "lines": self.lines})
            }
            "overseer.attention" => json!({"items": []}),
            _ => json!({}),
        }
    }

    fn push(&mut self, msg: &Value) {
        if let Some(s) = &mut self.subscribed {
            writeln!(s, "{msg}").ok();
        }
    }
}

struct FakeCore {
    held: Arc<Mutex<Held>>,
    paths: CorePaths,
    _home: tempfile::TempDir,
}

impl FakeCore {
    /// A core whose open conversation has `lines` lines.
    fn start(lines: u64) -> FakeCore {
        // Short, as a socket's path has a limit.
        let home = tempfile::tempdir_in("/tmp").unwrap();
        let paths = CorePaths::new(home.path(), "s");
        std::fs::create_dir_all(&paths.dir).unwrap();
        std::fs::write(&paths.operator_token, "t").unwrap();
        let listener = UnixListener::bind(&paths.socket).unwrap();
        let held = Arc::new(Mutex::new(Held {
            state: "thinking".into(),
            lines: (1..=lines).map(|n| line(n, "user")).collect(),
            ..Held::default()
        }));
        let h = held.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().map_while(Result::ok) {
                let h = h.clone();
                std::thread::spawn(move || {
                    for l in BufReader::new(&stream).lines().map_while(Result::ok) {
                        let ask: Value = serde_json::from_str(&l).unwrap();
                        let mut held = h.lock().unwrap();
                        let result = held.answer(ask["method"].as_str().unwrap(), &stream);
                        let msg = json!({"jsonrpc": "2.0", "id": ask["id"], "result": result});
                        writeln!(&stream, "{msg}").ok();
                    }
                });
            }
        });
        FakeCore {
            held,
            paths,
            _home: home,
        }
    }

    fn event(&self, kind: &str, fields: &Value, sent: bool) {
        let mut held = self.held.lock().unwrap();
        held.seq += 1;
        let mut params = fields.clone();
        params["seq"] = json!(held.seq);
        params["type"] = json!(kind);
        if sent {
            held.push(&json!({"method": "event", "params": params}));
        }
    }

    fn typing(&self, text: &str) {
        let fields = json!({"conversation": "o-1", "text": text});
        self.event("overseer.typing", &fields, true);
    }

    /// Keeps a line; `sent` is whether its event goes out.
    fn keep(&self, n: u64, sent: bool) {
        self.held.lock().unwrap().lines.push(line(n, "assistant"));
        let fields = json!({"conversation": "o-1", "line": line(n, "assistant")});
        self.event("overseer.line", &fields, sent);
    }

    /// The turn ends. As in the core, lines are marked delivered with no
    /// event but this one.
    fn end_turn(&self) {
        let conversation = {
            let mut held = self.held.lock().unwrap();
            held.state = "idle".into();
            for l in &mut held.lines {
                l["delivered"] = json!(true);
            }
            held.conversation()
        };
        self.event(
            "overseer.changed",
            &json!({"conversation": conversation}),
            true,
        );
    }

    fn reads(&self) -> usize {
        self.held.lock().unwrap().reads
    }

    fn subscribes(&self) -> usize {
        self.held.lock().unwrap().subscribes
    }

    fn drop_connection(&self) {
        let held = self.held.lock().unwrap();
        held.subscribed
            .as_ref()
            .unwrap()
            .shutdown(Shutdown::Both)
            .unwrap();
    }
}

fn line(n: u64, role: &str) -> Value {
    json!({"n": n, "role": role, "text": format!("line {n}"), "delivered": false, "atMs": n})
}

/// The app's side: the feed, and the mirror as the window's feed keeps it.
struct App {
    feed: FeedHandle,
    rx: mpsc::Receiver<FeedMsg>,
    mirror: Mirror,
    typed: usize,
}

impl App {
    fn follow(core: &FakeCore) -> App {
        let (tx, rx) = mpsc::channel();
        let (feed, _thread) =
            model::follow(core.paths.clone(), vec![], move |m| tx.send(m).is_ok());
        let mut app = App {
            feed,
            rx,
            mirror: Mirror::default(),
            typed: 0,
        };
        app.settle(core);
        app
    }

    /// Applies what comes for `time`.
    fn run(&mut self, time: Duration) {
        let end = Instant::now() + time;
        loop {
            match self
                .rx
                .recv_timeout(end.saturating_duration_since(Instant::now()))
            {
                Ok(FeedMsg::Snapshot(s)) => {
                    let kept = std::mem::take(&mut self.mirror.overseer);
                    self.mirror = Mirror::from_snapshot(&s);
                    self.mirror.overseer = kept;
                }
                Ok(FeedMsg::Event { seq, kind, params }) => {
                    self.typed += usize::from(kind == "overseer.typing");
                    if self.mirror.apply(seq, &kind, &params).is_err() {
                        self.feed.resubscribe();
                    }
                }
                Ok(FeedMsg::Overseer(read)) => self.mirror.overseer.replace(&read),
                Ok(_) => {}
                Err(RecvTimeoutError::Timeout) => return,
                Err(e) => panic!("the feed ended: {e}"),
            }
        }
    }

    /// Runs until the model holds exactly what a whole read answers now.
    fn settle(&mut self, core: &FakeCore) {
        let end = Instant::now() + Duration::from_secs(30);
        loop {
            self.run(Duration::from_millis(100));
            let held = core.held.lock().unwrap();
            let shown = &self.mirror.overseer;
            if shown.lines == held.lines && shown.conversation == held.conversation() {
                return;
            }
            assert!(
                Instant::now() < end,
                "the model never matched the core: {:#}\nwanted {:#}",
                shown.to_json(),
                json!(held.lines)
            );
        }
    }

    /// The Overseer writes for `n` ticks, each well apart, as its host sends them.
    fn write(&mut self, core: &FakeCore, n: usize) {
        for i in 0..n {
            core.typing(&"word ".repeat(i + 1));
            self.run(Duration::from_millis(120));
        }
    }
}

#[test]
fn an_answer_being_written_reads_nothing_and_ends_as_the_core_has_it() {
    let core = FakeCore::start(3);
    let mut app = App::follow(&core);
    app.run(Duration::from_millis(400));
    let before = core.reads();
    app.write(&core, 12);
    assert_eq!(app.typed, 12, "every tick reaches the window");
    assert_eq!(core.reads() - before, 0, "whole reads while it wrote");
    core.keep(4, true);
    core.end_turn();
    app.settle(&core);
    assert!(
        app.mirror
            .overseer
            .lines
            .iter()
            .all(|l| l["delivered"] == true)
    );
}

#[test]
fn a_line_missed_while_it_writes_is_read_again() {
    // The core says it dropped events.
    let core = FakeCore::start(3);
    let mut app = App::follow(&core);
    app.write(&core, 2);
    core.keep(4, false);
    core.held
        .lock()
        .unwrap()
        .push(&json!({"method": "missed", "params": {"seq": 0}}));
    app.settle(&core);

    // An event is lost without a word: the next tick shows the gap.
    core.keep(5, false);
    app.write(&core, 1);
    app.settle(&core);
    assert_eq!(core.subscribes(), 3);
}

#[test]
fn a_connection_lost_while_it_writes_is_made_up_for() {
    let core = FakeCore::start(3);
    let mut app = App::follow(&core);
    app.write(&core, 2);
    core.drop_connection();
    core.keep(4, false);
    core.typing("more");
    app.settle(&core);
    assert_eq!(core.subscribes(), 2);
    app.write(&core, 2);
    core.keep(5, true);
    core.end_turn();
    app.settle(&core);
}

#[test]
fn lines_and_ticks_out_of_order_end_as_the_core_has_them() {
    let core = FakeCore::start(3);
    let mut app = App::follow(&core);
    app.write(&core, 2);
    // A later line first, then the one before it, then a tick that is late.
    {
        let mut held = core.held.lock().unwrap();
        held.lines.push(line(4, "tool"));
        held.lines.push(line(5, "assistant"));
    }
    for (n, role) in [(5, "assistant"), (4, "tool")] {
        let fields = json!({"conversation": "o-1", "line": line(n, role)});
        core.event("overseer.line", &fields, true);
    }
    core.typing("late");
    app.settle(&core);
    core.end_turn();
    core.typing("later still");
    app.settle(&core);
}
