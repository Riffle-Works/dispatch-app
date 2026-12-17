//! The model's Overseer, kept by the real feed, matches what the core says:
//! the conversation's lines as they are said, and what waits on the person
//! once something is flagged and after it is answered.
//!
//! The Overseer and the run are the core's free stand-in agent
//! (`dispatch-fake-agent`, beside the core), so no model is called.

use std::process::Command;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use model::{FeedMsg, Mirror};
use serde_json::{Value, json};
use test_core::TestCore;

/// Applies feed messages until `ok` holds for the mirror, or fails saying what was awaited.
fn until(
    mirror: &mut Mirror,
    rx: &mpsc::Receiver<FeedMsg>,
    what: &str,
    ok: impl Fn(&Mirror) -> bool,
) {
    let deadline = Instant::now() + Duration::from_secs(60);
    while !ok(mirror) {
        let left = deadline.saturating_duration_since(Instant::now());
        assert!(
            !left.is_zero(),
            "timed out waiting for {what}: {:#}",
            mirror.overseer.to_json()
        );
        match rx.recv_timeout(left) {
            Ok(FeedMsg::Snapshot(s)) => {
                let kept = std::mem::take(&mut mirror.overseer);
                *mirror = Mirror::from_snapshot(&s);
                mirror.overseer = kept;
            }
            Ok(FeedMsg::Event { seq, kind, params }) => {
                mirror
                    .apply(seq, &kind, &params)
                    .expect("no gap in the events");
            }
            Ok(FeedMsg::Overseer(read)) => mirror.overseer.replace(&read),
            Ok(FeedMsg::RunLog { run, log }) => mirror.run_logs.replace(&run, &log),
            Ok(FeedMsg::RunEntry(params)) => {
                mirror.run_logs.push(&params);
            }
            Ok(FeedMsg::State(_)) | Err(_) => {}
        }
    }
}

fn texts(mirror: &Mirror) -> Vec<String> {
    mirror
        .overseer
        .lines
        .iter()
        .map(|l| {
            format!(
                "{}: {}",
                l["role"].as_str().unwrap(),
                l["text"].as_str().unwrap()
            )
        })
        .collect()
}

fn git(dir: &std::path::Path, args: &[&str]) {
    let out = Command::new("git")
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(
        out.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&out.stderr)
    );
}

/// A project with one task, and a run on it whose first step asks a tool approval.
fn start_a_run_that_asks(core: &TestCore, client: &core_client::Client, fake: &std::path::Path) {
    let repo = core.folder("repo");
    git(&repo, &["init", "-q", "-b", "main"]);
    std::fs::write(repo.join("README.md"), "x\n").unwrap();
    git(&repo, &["add", "."]);
    git(
        &repo,
        &[
            "-c",
            "user.name=T",
            "-c",
            "user.email=t@example.invalid",
            "commit",
            "-qm",
            "x",
        ],
    );
    client
        .call("project.add", &json!({"path": repo, "name": "p"}))
        .unwrap();
    let task = client
        .call(
            "task.create",
            &json!({"project": "p", "title": "Run a command", "status": "ready"}),
        )
        .unwrap()["task"]["id"]
        .clone();
    let run_script = core.folder("scripts").join("run.json");
    std::fs::write(
        &run_script,
        json!({"work": [{"tool": "Bash", "input": {"command": "true"}, "ask": true}]}).to_string(),
    )
    .unwrap();
    client
        .call(
            "run.start",
            &json!({"project": "p", "task": task, "agent": "claude", "program": fake,
                    "env": {"DISPATCH_FAKE_SCRIPT": run_script}}),
        )
        .unwrap();
}

#[test]
fn the_model_follows_the_conversation_and_what_waits_on_the_person() {
    let Some(core) = TestCore::start("follows_the_overseer") else {
        return;
    };
    let fake = core.bin.with_file_name("dispatch-fake-agent");
    if !fake.is_file() {
        eprintln!("follows_the_overseer: skipped, no dispatch-fake-agent beside the core");
        return;
    }
    let (tx, rx) = mpsc::channel();
    let (feed, _thread) = model::follow(core.paths(), vec![core.bin.clone()], move |m| {
        tx.send(m).is_ok()
    });
    let client = core.client();
    let mut mirror = Mirror::default();

    let script = core.folder("scripts").join("overseer.json");
    std::fs::write(&script, json!({"work": [{"say": "Noted."}]}).to_string()).unwrap();
    let opened = client
        .call(
            "overseer.open",
            &json!({"agent": "claude", "program": fake, "env": {"DISPATCH_FAKE_SCRIPT": script}}),
        )
        .unwrap();
    let id = opened["id"].clone();
    until(&mut mirror, &rx, "the open conversation", |m| {
        m.overseer.conversation["id"] == id
    });

    client
        .call("overseer.say", &json!({"text": "hello there"}))
        .unwrap();
    until(&mut mirror, &rx, "the reply", |m| {
        texts(m).iter().any(|t| t == "assistant: Noted.")
    });
    assert_eq!(texts(&mirror)[0], "user: hello there");
    // The core marks the person's line delivered in an event of its own,
    // which may land after the reply.
    let fresh = client.call("overseer.conversation", &json!({})).unwrap();
    let lines = fresh["lines"].as_array().unwrap().clone();
    until(&mut mirror, &rx, "the core's lines", |m| {
        m.overseer.lines == lines
    });

    // A run that asks a tool approval: flagged, and it waits on the person.
    start_a_run_that_asks(&core, &client, &fake);
    let gate = |m: &Mirror| {
        m.overseer
            .items
            .iter()
            .find(|i| i["kind"] == "gate")
            .cloned()
    };
    until(&mut mirror, &rx, "the run's gate in what waits", |m| {
        gate(m).is_some()
    });
    let item = gate(&mirror).unwrap();
    assert_eq!(item["choices"][0], "approve", "{item}");
    // The report names the gate in its refs; its words say what waits.
    until(&mut mirror, &rx, "the flag's report line", |m| {
        m.overseer
            .lines
            .iter()
            .any(|l| l["role"] == "report" && l["refs"]["item"] == item["item"])
    });

    client
        .call(
            "overseer.answer",
            &json!({"item": item["item"], "choice": "approve"}),
        )
        .unwrap();
    feed.reread_overseer();
    until(&mut mirror, &rx, "the answered gate to leave", |m| {
        gate(m).is_none()
    });
    let fresh: Value = client.call("overseer.attention", &json!({})).unwrap();
    assert!(
        !fresh["items"]
            .as_array()
            .unwrap()
            .iter()
            .any(|i| i["item"] == item["item"]),
        "{fresh}"
    );
}
