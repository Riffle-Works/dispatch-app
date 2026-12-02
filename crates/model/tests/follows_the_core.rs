//! Step 1's proof: after any sequence of changes, the app's model (snapshot,
//! then each event through the real feed) equals a fresh snapshot of the core.
//!
//! Each run makes a seeded random sequence of changes through the core's API:
//! projects, tasks and their fields, comments and claims, terminals, sessions,
//! channels, docs and memory. A change the core refuses is fine (the sequence
//! is random); it still counts toward nothing being missed.

use std::sync::mpsc;
use std::time::{Duration, Instant};

use core_client::Client;
use model::{FeedMsg, Mirror};
use serde_json::{Value, json};
use test_core::TestCore;

/// A small deterministic generator, so a failing seed can be rerun.
struct Rng(u64);

impl Rng {
    fn next(&mut self) -> u64 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        self.0
    }

    fn below(&mut self, n: usize) -> usize {
        usize::try_from(self.next() % (n.max(1) as u64)).unwrap()
    }

    fn pick<'a>(&mut self, items: &'a [Value]) -> Option<&'a Value> {
        if items.is_empty() {
            None
        } else {
            Some(&items[self.below(items.len())])
        }
    }
}

/// One random change. Returns the method called, for the failure message.
fn change(core: &TestCore, client: &Client, rng: &mut Rng, step: usize) -> String {
    let projects = client.call("project.list", &json!({})).unwrap()["projects"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let project = rng.pick(&projects).map(|p| p["id"].clone());
    let tasks = match &project {
        Some(p) => client
            .call("task.list", &json!({"project": p, "all": true}))
            .unwrap()["tasks"]
            .as_array()
            .cloned()
            .unwrap_or_default(),
        None => vec![],
    };
    let task = rng.pick(&tasks).map(|t| t["id"].clone());
    let terminals = client.call("terminal.list", &json!({})).unwrap()["terminals"]
        .as_array()
        .cloned()
        .unwrap_or_default();
    let (method, params) = match (rng.below(16), &project, &task) {
        (0 | 1, _, _) | (_, None, _) => {
            let dir = core.folder(&format!("p{step}"));
            ("project.add", json!({"path": dir}))
        }
        (2, Some(p), _) if projects.len() > 2 => ("project.remove", json!({"project": p})),
        (3 | 4, Some(p), _) | (_, Some(p), None) => (
            "task.create",
            json!({"project": p, "title": format!("Task {step}"), "priority": "high"}),
        ),
        (5, Some(p), Some(t)) => {
            let priority = ["urgent", "high", "medium", "low", "none"][rng.below(5)];
            (
                "task.set",
                json!({"project": p, "id": t, "priority": priority, "title": format!("Renamed {step}")}),
            )
        }
        (6, Some(p), Some(t)) => (
            "task.comment",
            json!({"project": p, "id": t, "text": format!("comment {step}")}),
        ),
        (7, Some(p), Some(t)) => (
            "task.claim",
            json!({"project": p, "id": t, "holder": "human:test", "writes": ["src/**"]}),
        ),
        (8, Some(p), Some(t)) => (
            "task.release",
            json!({"project": p, "id": t, "holder": "human:test"}),
        ),
        (9, Some(p), Some(t)) => ("task.remove", json!({"project": p, "id": t})),
        (10, _, _) => (
            "terminal.run",
            json!({"argv": ["sleep", "120"], "name": format!("term{step}")}),
        ),
        (11, _, _) => match rng.pick(&terminals) {
            Some(t) if t["state"] == "live" => ("terminal.kill", json!({"terminal": t["id"]})),
            Some(t) => ("terminal.remove", json!({"terminal": t["id"]})),
            None => ("channel.join", json!({"channel": "general"})),
        },
        (12, _, _) => (
            "session.join",
            json!({"client": "test-agent", "cwd": core.core_home()}),
        ),
        (13, _, _) => (
            "channel.join",
            json!({"channel": format!("c{}", rng.below(3)), "member": "agent:test/x"}),
        ),
        (14, Some(p), _) => (
            "doc.create",
            json!({"project": p, "title": format!("Doc {step}"), "body": "# Hi\n\ntext\n"}),
        ),
        (_, Some(p), _) => (
            "memory.save",
            json!({"project": p, "kind": "fact", "title": format!("Fact {step}"), "scope": "personal"}),
        ),
    };
    let result = client.call(method, &params);
    format!(
        "{method} {params} -> {}",
        result.map_or_else(|e| format!("refused: {e}"), |_| "ok".into())
    )
}

/// Applies feed messages until the mirror reaches `seq`, or fails after a while.
fn catch_up(mirror: &mut Mirror, rx: &mpsc::Receiver<FeedMsg>, seq: u64) {
    let deadline = Instant::now() + Duration::from_secs(20);
    while mirror.seq < seq {
        let left = deadline.saturating_duration_since(Instant::now());
        assert!(
            !left.is_zero(),
            "the model stopped at seq {} of {seq}",
            mirror.seq
        );
        match rx.recv_timeout(left) {
            Ok(FeedMsg::Snapshot(s)) => *mirror = Mirror::from_snapshot(&s),
            Ok(FeedMsg::Event { seq, kind, params }) => {
                mirror
                    .apply(seq, &kind, &params)
                    .expect("no gap in the events");
            }
            Ok(
                FeedMsg::State(_)
                | FeedMsg::Overseer(_)
                | FeedMsg::RunLog { .. }
                | FeedMsg::RunEntry(_),
            )
            | Err(_) => {}
        }
    }
}

fn run(seed: u64, steps: usize) {
    let Some(core) = TestCore::start("follows_the_core") else {
        return;
    };
    let (tx, rx) = mpsc::channel();
    let (_feed, _thread) = model::follow(core.paths(), vec![core.bin.clone()], move |m| {
        tx.send(m).is_ok()
    });
    let client = core.client();
    let mut rng = Rng(seed);
    let mut log = Vec::new();
    for step in 0..steps {
        log.push(change(&core, &client, &mut rng, step));
    }
    // Sessions joined above leave nothing running; their terminals were killed or will be on drop.
    let seq = client.call("core.status", &json!({})).unwrap()["seq"]
        .as_u64()
        .unwrap();
    let mut mirror = Mirror::default();
    catch_up(&mut mirror, &rx, seq);

    let fresh = core.client().call("events.subscribe", &json!({})).unwrap();
    let fresh = Mirror::from_snapshot(&fresh);
    assert_eq!(
        fresh.seq, mirror.seq,
        "something changed after the sequence ended"
    );
    let (got, want) = (mirror.normalized(), fresh.normalized());
    for (name, list) in &want {
        assert!(
            &got[name] == list,
            "seed {seed}: the model's `{name}` differs from a fresh snapshot:\n{}\nafter:\n{}",
            differences(&got[name], list),
            log.join("\n")
        );
    }
    let ok = log.iter().filter(|l| l.ends_with("-> ok")).count();
    assert!(
        ok * 2 > steps,
        "seed {seed}: most changes were refused:\n{}",
        log.join("\n")
    );
}

/// The elements only one side has, or has differently, one per line.
fn differences(got: &Value, want: &Value) -> String {
    let (got, want) = (got.as_array().unwrap(), want.as_array().unwrap());
    let mut out = Vec::new();
    for g in got.iter().filter(|g| !want.contains(g)) {
        out.push(format!("  model only: {g}"));
    }
    for w in want.iter().filter(|w| !got.contains(w)) {
        out.push(format!("  core only:  {w}"));
    }
    out.join("\n")
}

#[test]
fn the_model_matches_a_fresh_snapshot_after_random_changes() {
    for seed in [0x9e37_79b9_7f4a_7c15, 0x2545_f491_4f6c_dd1d, 7] {
        run(seed, 60);
    }
}
