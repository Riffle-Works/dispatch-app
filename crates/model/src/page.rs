//! What a webview is told of the mirror's lists, so its copy stays equal
//! without being sent them again: every list once, then each event's edits by
//! position. The page's side is `web/src/core/batch.ts`.
//!
//! An edit is only right on the lists it was made for, so each message says
//! where it follows: `epoch` names the snapshot the mirror was made from, and
//! `from` is the `seq` of the message before it. A page whose lists stand at
//! `from` or later, but before `seq`, applies it; one that stands earlier
//! missed something and reads `lists` again; one at `seq` or later has it.

use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{Value, json};

use crate::mirror::{Change, Edit, Mirror};

/// Where the messages to the page stand.
#[derive(Debug, Default)]
pub struct Page {
    epoch: u64,
    seq: u64,
}

impl Page {
    /// Every list, as `mirror` has them now: for a page that loads or missed
    /// something.
    pub fn lists(&self, mirror: &Mirror) -> Value {
        json!({ "epoch": self.epoch, "seq": mirror.seq, "lists": mirror.lists })
    }

    /// The message for a mirror made anew from a snapshot: every list.
    pub fn renew(&mut self, mirror: &Mirror) -> Value {
        // The time, so a page that outlives this process (the dev bridge's)
        // never takes the next one's edits for its own.
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(0));
        self.epoch = now.max(self.epoch + 1);
        self.seq = mirror.seq;
        let mut msg = self.lists(mirror);
        msg["whole"] = Value::Bool(true);
        msg
    }

    /// The message for the event `mirror` applied last, if it changed a list.
    pub fn edits(&mut self, mirror: &Mirror, change: &Change) -> Option<Value> {
        if change.edits.is_empty() {
            return None;
        }
        let edits: Vec<Value> = change
            .edits
            .iter()
            .map(|e| match e {
                Edit::Put { list, at } => {
                    json!({ "list": list, "at": at, "item": mirror.list(list)[*at] })
                }
                Edit::Gone { list, at } => json!({ "list": list, "gone": at }),
            })
            .collect();
        let from = std::mem::replace(&mut self.seq, mirror.seq);
        Some(json!({ "epoch": self.epoch, "from": from, "seq": self.seq, "edits": edits }))
    }
}

#[cfg(test)]
mod tests {
    use serde_json::Map;

    use super::*;
    use crate::mirror::LISTS;

    /// A page by the rules above, as `batch.ts` follows them.
    struct Copy {
        epoch: u64,
        seq: u64,
        lists: Map<String, Value>,
        rereads: u32,
    }

    impl Copy {
        fn of(now: &Value) -> Copy {
            Copy {
                epoch: now["epoch"].as_u64().unwrap(),
                seq: now["seq"].as_u64().unwrap(),
                lists: now["lists"].as_object().unwrap().clone(),
                rereads: 0,
            }
        }

        fn hear(&mut self, msg: &Value, page: &Page, mirror: &Mirror) {
            let at = |k: &str| msg[k].as_u64().unwrap();
            if (at("epoch"), at("seq")) <= (self.epoch, self.seq) {
                return;
            }
            let missed =
                msg["whole"] != true && (at("epoch") != self.epoch || at("from") > self.seq);
            if missed || msg["whole"] == true {
                let rereads = self.rereads + u32::from(missed);
                let now = if missed {
                    page.lists(mirror)
                } else {
                    msg.clone()
                };
                *self = Copy {
                    rereads,
                    ..Copy::of(&now)
                };
                return;
            }
            self.seq = at("seq");
            for e in msg["edits"].as_array().unwrap() {
                let list = self.lists[e["list"].as_str().unwrap()]
                    .as_array_mut()
                    .unwrap();
                if let Some(gone) = e["gone"].as_array() {
                    for i in gone.iter().rev() {
                        list.remove(usize::try_from(i.as_u64().unwrap()).unwrap());
                    }
                } else {
                    let i = usize::try_from(e["at"].as_u64().unwrap()).unwrap();
                    if i == list.len() {
                        list.push(e["item"].clone());
                    } else {
                        list[i] = e["item"].clone();
                    }
                }
            }
        }
    }

    /// The next number of a small repeatable generator, below `n`.
    fn roll(seed: &mut u64, n: u64) -> u64 {
        *seed ^= *seed << 13;
        *seed ^= *seed >> 7;
        *seed ^= *seed << 17;
        *seed % n
    }

    fn snapshot(seed: &mut u64) -> Value {
        let mut s = json!({ "seq": roll(seed, 50) });
        for name in LISTS {
            let mut items: Vec<u64> = (0..10).filter(|_| roll(seed, 2) == 0).collect();
            if roll(seed, 2) == 0 {
                items.reverse();
            }
            s[*name] = items.into_iter().map(|i| element(name, i, seed)).collect();
        }
        s
    }

    fn element(list: &str, i: u64, seed: &mut u64) -> Value {
        let (project, id, x) = (format!("p{}", i % 3), format!("i{i}"), roll(seed, 1000));
        match list {
            "projects" => json!({ "id": project, "x": x }),
            "channels" => json!({ "name": id, "x": x }),
            "claims" => json!({ "project": project, "task": id, "x": x }),
            "memory" => json!({ "project": project, "entry": { "id": id, "x": x } }),
            "sessions" if i > 6 => json!({ "id": id, "device": "d", "machine": "m", "x": x }),
            "sessions" => json!({ "id": id, "state": "blocked", "x": x }),
            _ => json!({ "project": project, "id": id, "x": x }),
        }
    }

    /// Any event that touches a list, for an element that may not be there.
    fn event(seed: &mut u64) -> (&'static str, Value) {
        let i = roll(seed, 14);
        let mut of = |list: &str| element(list, i, seed);
        let gone = json!({ "project": format!("p{}", i % 3), "id": format!("i{i}"), "task": format!("i{i}") });
        let mut task = gone.clone();
        task["rev"] = json!(i);
        task["fields"] = json!({ "status": of("tasks")["x"] });
        task["record"] = json!({ "text": "hi" });
        let kinds = [
            ("board.reset", json!({ "project": "p1" })),
            ("project.removed", json!({ "id": format!("p{}", i % 3) })),
            ("project.changed", json!({ "project": of("projects") })),
            ("channel.changed", json!({ "channel": of("channels") })),
            (
                "claim.granted",
                json!({ "project": "p0", "claim": of("claims") }),
            ),
            ("claim.granted", json!({ "project": "p0", "claim": null })),
            ("claim.released", gone.clone()),
            ("doc.changed", json!({ "doc": of("docs") })),
            ("doc.removed", gone.clone()),
            ("followup.changed", json!({ "followup": of("followups") })),
            (
                "memory.changed",
                json!({ "project": "p1", "entry": { "id": i } }),
            ),
            ("message.sent", json!({})),
            ("overseer.line", json!({})),
            ("not.known", json!({})),
            ("run.started", json!({ "run": of("runs") })),
            ("run.changed", json!({ "run": of("runs") })),
            ("run.changed", json!({})),
            (
                "run.security",
                json!({ "run": format!("i{i}"), "security": i }),
            ),
            ("session.changed", json!({ "session": of("sessions") })),
            ("session.removed", gone.clone()),
            (
                "session.teammate",
                json!({ "id": format!("i{i}"), "session": { "id": format!("i{i}"), "device": "d" } }),
            ),
            ("session.teammate", gone.clone()),
            ("task.created", task.clone()),
            ("task.changed", task.clone()),
            ("task.changed", task.clone()),
            ("task.appended", task),
            ("task.removed", gone.clone()),
            ("terminal.changed", json!({ "terminal": of("terminals") })),
            ("terminal.removed", gone),
            ("watch.fired", json!({ "watch": of("watches") })),
        ];
        let n = u64::try_from(kinds.len()).unwrap();
        // A reset and a removed project empty much, so they come less often.
        let pick = match roll(seed, n) {
            0 | 1 if roll(seed, 4) > 0 => 25,
            k => usize::try_from(k).unwrap(),
        };
        kinds[pick].clone()
    }

    #[test]
    fn a_page_told_only_the_edits_has_the_mirrors_lists_after_any_events() {
        let mut rereads = 0;
        for start in 1..=60_u64 {
            let mut seed = start.wrapping_mul(0x9e37_79b9_7f4a_7c15);
            let (mut page, mut mirror) = (Page::default(), Mirror::default());
            let mut copy = Copy::of(&page.lists(&mirror));
            let mut told = page.renew(&Mirror::from_snapshot(&snapshot(&mut seed)));
            for step in 0..300 {
                let msg = if step == 0 || roll(&mut seed, 60) == 0 {
                    // The core restarted, or the feed subscribed again.
                    mirror = Mirror::from_snapshot(&snapshot(&mut seed));
                    Some(page.renew(&mirror))
                } else {
                    let (kind, params) = event(&mut seed);
                    let change = mirror.apply(mirror.seq + 1, kind, &params).unwrap();
                    page.edits(&mirror, &change)
                };
                match roll(&mut seed, 40) {
                    // The page loads again, between messages.
                    0 => {
                        copy = Copy {
                            rereads: copy.rereads,
                            ..Copy::of(&page.lists(&mirror))
                        }
                    }
                    // A message is lost; the next one shows it.
                    1 if msg.is_some() => continue,
                    // The last one comes twice.
                    2 => copy.hear(&told, &page, &mirror),
                    _ => {}
                }
                let Some(msg) = msg else { continue };
                copy.hear(&msg, &page, &mirror);
                assert_eq!(copy.lists, mirror.lists, "history {start}, step {step}");
                told = msg;
            }
            rereads += copy.rereads;
        }
        assert!(rereads > 60, "missed messages were seen: {rereads}");
    }

    #[test]
    fn a_changed_element_is_sent_alone_whatever_the_size_of_its_list() {
        let runs: Vec<Value> = (0..400)
            .map(|i| json!({ "id": format!("r{i}"), "body": "x".repeat(1800) }))
            .collect();
        let mut mirror = Mirror::from_snapshot(&json!({ "seq": 7, "runs": runs }));
        let mut page = Page::default();
        page.renew(&mirror);
        let mut run = mirror.list("runs")[3].clone();
        run["state"] = json!("working");
        let change = mirror
            .apply(8, "run.changed", &json!({ "run": run }))
            .unwrap();
        let msg = page.edits(&mirror, &change).unwrap();
        assert_eq!(
            msg["edits"],
            json!([{ "list": "runs", "at": 3, "item": run }])
        );
        assert_eq!((&msg["from"], &msg["seq"]), (&json!(7), &json!(8)));
        assert!(msg.to_string().len() < 2100);
    }

    #[test]
    fn an_event_that_changes_no_element_sends_nothing() {
        let mut mirror =
            Mirror::from_snapshot(&json!({ "seq": 1, "tasks": [{ "project": "p", "id": "t" }] }));
        let mut page = Page::default();
        page.renew(&mirror);
        for (seq, kind, params) in [
            (
                2,
                "task.changed",
                json!({ "project": "p", "id": "other", "rev": 1, "fields": { "a": 1 } }),
            ),
            (3, "task.removed", json!({ "project": "p", "id": "other" })),
            (4, "message.sent", json!({})),
        ] {
            let change = mirror.apply(seq, kind, &params).unwrap();
            assert_eq!(page.edits(&mirror, &change), None, "{kind}");
        }
        // The next edit still follows what the page has.
        let change = mirror
            .apply(5, "task.removed", &json!({ "project": "p", "id": "t" }))
            .unwrap();
        let msg = page.edits(&mirror, &change).unwrap();
        assert_eq!(msg["from"], 1);
        assert_eq!(msg["edits"], json!([{ "list": "tasks", "gone": [0] }]));
    }
}
