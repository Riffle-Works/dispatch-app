//! The app's copy of the core's state, kept in step by snapshot-then-events.
//!
//! Pure: it takes a snapshot and events and says what changed, so it tests
//! without a socket. Each element is kept as the JSON the core sent, unknown
//! fields included, because mods read it as JSON and the core's outputs only
//! grow. How each event changes the snapshot is the `RULES` table, one row per
//! row of the schema's `x-events[].apply` prose.

use std::collections::{BTreeSet, VecDeque};

use serde_json::{Map, Value};

/// The snapshot's lists, in the order the core sends them.
pub const LISTS: &[&str] = &[
    "projects",
    "terminals",
    "sessions",
    "channels",
    "tasks",
    "claims",
    "runs",
    "docs",
    "memory",
];

/// How many recent events the model keeps for mods that react to them.
const RECENT: usize = 200;

/// How one kind of event changes the snapshot. Paths are JSON pointers.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Op {
    /// Replace the element of `list` whose key matches the event's `item`, or append it.
    Upsert {
        list: &'static str,
        item: &'static str,
        key: &'static [&'static str],
    },
    /// Like `Upsert`; when the event has no `item`, remove the element of
    /// `list` whose key equals the event's own (same paths).
    Put {
        list: &'static str,
        item: &'static str,
        key: &'static [&'static str],
    },
    /// Remove the elements of `list` whose key (`elem` paths) equals the event's (`event` paths).
    Remove {
        list: &'static str,
        elem: &'static [&'static str],
        event: &'static [&'static str],
    },
    /// `memory.changed`: the element is `{project, entry}`.
    Memory,
    /// `claim.granted`: the element is the event's `claim` with its `project`,
    /// which the event carries beside it rather than inside.
    ClaimGranted,
    /// `task.created`: a new task with every field at `rev`.
    TaskCreated,
    /// `task.changed`: set each field at `rev`.
    TaskChanged,
    /// `task.appended`: append the record.
    TaskAppended,
    /// `board.reset`: drop the project's tasks and claims, then take a fresh snapshot.
    BoardReset,
    /// `project.removed`: drop the project and everything of it. The schema's
    /// prose names only the project; a fresh snapshot drops its tasks, claims,
    /// docs and memory too (see `docs/core-changes.md`).
    ProjectRemoved,
    /// `sync.role`: remember the project's syncer (not part of the snapshot's lists).
    SyncRole,
    /// The snapshot does not change; mods may still react to the event.
    Nothing,
}

/// One row: an event type and what it does.
#[derive(Debug, Clone, Copy)]
pub struct Rule {
    pub event: &'static str,
    pub op: Op,
}

const ID: &[&str] = &["/id"];

/// Every event the schema lists, with its rule. A test holds this to the schema.
pub const RULES: &[Rule] = &[
    Rule {
        event: "board.reset",
        op: Op::BoardReset,
    },
    Rule {
        event: "channel.changed",
        op: Op::Upsert {
            list: "channels",
            item: "/channel",
            key: &["/name"],
        },
    },
    Rule {
        event: "claim.granted",
        op: Op::ClaimGranted,
    },
    Rule {
        event: "claim.released",
        op: Op::Remove {
            list: "claims",
            elem: &["/project", "/task"],
            event: &["/project", "/task"],
        },
    },
    Rule {
        event: "delivery.changed",
        op: Op::Nothing,
    },
    Rule {
        event: "doc.changed",
        op: Op::Upsert {
            list: "docs",
            item: "/doc",
            key: &["/project", "/id"],
        },
    },
    Rule {
        event: "doc.removed",
        op: Op::Remove {
            list: "docs",
            elem: &["/project", "/id"],
            event: &["/project", "/id"],
        },
    },
    Rule {
        event: "home.moved",
        op: Op::Nothing,
    },
    Rule {
        event: "lead.changed",
        op: Op::Nothing,
    },
    Rule {
        event: "link.refused",
        op: Op::Nothing,
    },
    Rule {
        event: "memory.changed",
        op: Op::Memory,
    },
    Rule {
        event: "memory.proposal",
        op: Op::Nothing,
    },
    Rule {
        event: "message.sent",
        op: Op::Nothing,
    },
    Rule {
        event: "overseer.action",
        op: Op::Nothing,
    },
    Rule {
        event: "overseer.changed",
        op: Op::Nothing,
    },
    Rule {
        event: "overseer.line",
        op: Op::Nothing,
    },
    Rule {
        event: "overseer.reported",
        op: Op::Nothing,
    },
    Rule {
        event: "project.added",
        op: Op::Upsert {
            list: "projects",
            item: "/project",
            key: ID,
        },
    },
    Rule {
        event: "project.removed",
        op: Op::ProjectRemoved,
    },
    Rule {
        event: "run.changed",
        op: Op::Upsert {
            list: "runs",
            item: "/run",
            key: ID,
        },
    },
    Rule {
        event: "run.entry",
        op: Op::Nothing,
    },
    Rule {
        event: "run.started",
        op: Op::Upsert {
            list: "runs",
            item: "/run",
            key: ID,
        },
    },
    Rule {
        event: "session.changed",
        op: Op::Upsert {
            list: "sessions",
            item: "/session",
            key: ID,
        },
    },
    Rule {
        event: "session.removed",
        op: Op::Remove {
            list: "sessions",
            elem: ID,
            event: ID,
        },
    },
    Rule {
        event: "session.started",
        op: Op::Upsert {
            list: "sessions",
            item: "/session",
            key: ID,
        },
    },
    Rule {
        event: "session.teammate",
        op: Op::Put {
            list: "sessions",
            item: "/session",
            key: ID,
        },
    },
    Rule {
        event: "sync.role",
        op: Op::SyncRole,
    },
    Rule {
        event: "task.appended",
        op: Op::TaskAppended,
    },
    Rule {
        event: "task.changed",
        op: Op::TaskChanged,
    },
    Rule {
        event: "task.created",
        op: Op::TaskCreated,
    },
    Rule {
        event: "task.removed",
        op: Op::Remove {
            list: "tasks",
            elem: &["/project", "/id"],
            event: &["/project", "/id"],
        },
    },
    Rule {
        event: "team.departure",
        op: Op::Nothing,
    },
    Rule {
        event: "terminal.changed",
        op: Op::Upsert {
            list: "terminals",
            item: "/terminal",
            key: ID,
        },
    },
    Rule {
        event: "terminal.ended",
        op: Op::Upsert {
            list: "terminals",
            item: "/terminal",
            key: ID,
        },
    },
    Rule {
        event: "terminal.removed",
        op: Op::Remove {
            list: "terminals",
            elem: ID,
            event: ID,
        },
    },
    Rule {
        event: "terminal.started",
        op: Op::Upsert {
            list: "terminals",
            item: "/terminal",
            key: ID,
        },
    },
];

/// The rule for an event type, if this build knows it.
pub fn rule(event: &str) -> Option<&'static Rule> {
    RULES.iter().find(|r| r.event == event)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MirrorError {
    /// An event arrived out of order: subscribe again for a fresh snapshot.
    Gap { expected: u64, got: u64 },
}

/// What one event did to the model.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Change {
    /// The lists that changed.
    pub lists: BTreeSet<&'static str>,
    /// Sessions that were not blocked before this event and are now.
    pub newly_blocked: Vec<String>,
    /// The core asked for a fresh snapshot (`board.reset`).
    pub resnapshot: bool,
}

impl Change {
    pub fn is_empty(&self) -> bool {
        self.lists.is_empty() && self.newly_blocked.is_empty() && !self.resnapshot
    }

    pub fn merge(&mut self, other: Change) {
        self.lists.extend(other.lists);
        self.newly_blocked.extend(other.newly_blocked);
        self.resnapshot |= other.resnapshot;
    }
}

/// The core's state as this app knows it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Mirror {
    /// The last event applied.
    pub seq: u64,
    /// Each of `LISTS`, as JSON arrays.
    pub lists: Map<String, Value>,
    /// Each project's syncer, from `sync.role`, by project id.
    pub syncers: Map<String, Value>,
    /// The latest events, oldest first, whatever their rule.
    pub recent: VecDeque<Value>,
    /// Events of types this build does not know: counted, never fatal.
    pub unknown: u64,
}

impl Mirror {
    /// A mirror of an `events.subscribe` answer. Lists the snapshot lacks start empty.
    pub fn from_snapshot(snapshot: &Value) -> Mirror {
        let mut lists = Map::new();
        for name in LISTS {
            let list = snapshot.get(*name).filter(|v| v.is_array()).cloned();
            lists.insert(
                (*name).to_owned(),
                list.unwrap_or_else(|| Value::Array(vec![])),
            );
        }
        Mirror {
            seq: snapshot["seq"].as_u64().unwrap_or(0),
            lists,
            ..Mirror::default()
        }
    }

    /// One list, empty when the snapshot had none.
    pub fn list(&self, name: &str) -> &[Value] {
        self.lists
            .get(name)
            .and_then(Value::as_array)
            .map_or(&[], Vec::as_slice)
    }

    fn list_mut(&mut self, name: &str) -> &mut Vec<Value> {
        let slot = self
            .lists
            .entry(name.to_owned())
            .or_insert_with(|| Value::Array(vec![]));
        if !slot.is_array() {
            *slot = Value::Array(vec![]);
        }
        match slot {
            Value::Array(items) => items,
            _ => unreachable!("made an array above"),
        }
    }

    /// Applies one event. Events at or below `seq` are already in the
    /// snapshot and change nothing; a gap is an error, and the caller should
    /// take a fresh snapshot.
    pub fn apply(&mut self, seq: u64, kind: &str, event: &Value) -> Result<Change, MirrorError> {
        if seq <= self.seq {
            return Ok(Change::default());
        }
        if seq != self.seq + 1 {
            return Err(MirrorError::Gap {
                expected: self.seq + 1,
                got: seq,
            });
        }
        self.seq = seq;
        self.recent.push_back(event.clone());
        while self.recent.len() > RECENT {
            self.recent.pop_front();
        }
        let Some(rule) = rule(kind) else {
            self.unknown += 1;
            return Ok(Change::default());
        };
        let mut change = Change::default();
        match rule.op {
            Op::Upsert { list, item, key } => {
                let Some(item) = event.pointer(item) else {
                    return Ok(change);
                };
                if list == "sessions" {
                    change.newly_blocked = self.newly_blocked(item);
                }
                upsert(self.list_mut(list), item.clone(), key);
                change.lists.insert(list);
            }
            Op::Put { list, item, key } => {
                if let Some(item) = event.pointer(item) {
                    if list == "sessions" {
                        change.newly_blocked = self.newly_blocked(item);
                    }
                    upsert(self.list_mut(list), item.clone(), key);
                } else {
                    let want: Vec<Option<&Value>> = key.iter().map(|p| event.pointer(p)).collect();
                    self.list_mut(list)
                        .retain(|x| key.iter().map(|p| x.pointer(p)).collect::<Vec<_>>() != want);
                }
                change.lists.insert(list);
            }
            Op::Remove {
                list,
                elem,
                event: at,
            } => {
                let want: Vec<Option<&Value>> = at.iter().map(|p| event.pointer(p)).collect();
                self.list_mut(list)
                    .retain(|x| elem.iter().map(|p| x.pointer(p)).collect::<Vec<_>>() != want);
                change.lists.insert(list);
            }
            Op::Memory => {
                let item =
                    serde_json::json!({ "project": event["project"], "entry": event["entry"] });
                upsert(self.list_mut("memory"), item, &["/project", "/entry/id"]);
                change.lists.insert("memory");
            }
            Op::ClaimGranted => {
                let mut claim = event["claim"].clone();
                if let Value::Object(fields) = &mut claim {
                    fields.insert("project".into(), event["project"].clone());
                    upsert(self.list_mut("claims"), claim, &["/project", "/task"]);
                    change.lists.insert("claims");
                }
            }
            Op::TaskCreated | Op::TaskChanged | Op::TaskAppended => {
                self.apply_task(rule.op, event);
                change.lists.insert("tasks");
            }
            Op::BoardReset => {
                let project = event["project"].clone();
                for list in ["tasks", "claims"] {
                    self.list_mut(list).retain(|x| x["project"] != project);
                    change.lists.insert(list);
                }
                change.resnapshot = true;
            }
            Op::ProjectRemoved => self.remove_project(&event["id"], &mut change),
            Op::SyncRole => {
                if let Some(p) = event["project"].as_str() {
                    self.syncers.insert(p.to_owned(), event["syncer"].clone());
                }
            }
            Op::Nothing => {}
        }
        Ok(change)
    }

    /// `task.created`, `task.changed` and `task.appended`.
    fn apply_task(&mut self, op: Op, event: &Value) {
        if op == Op::TaskCreated {
            let rev = event["rev"].clone();
            let fields = event["fields"].as_object().cloned().unwrap_or_default();
            let revs: Map<String, Value> =
                fields.keys().map(|k| (k.clone(), rev.clone())).collect();
            let task = serde_json::json!({
                "project": event["project"],
                "id": event["id"],
                "fields": fields,
                "revs": revs,
                "records": [],
                "pending": false,
            });
            upsert(self.list_mut("tasks"), task, &["/project", "/id"]);
            return;
        }
        let Some(task) = self.task_mut(event) else {
            return;
        };
        if op == Op::TaskChanged {
            let rev = event["rev"].clone();
            for (k, v) in event["fields"].as_object().into_iter().flatten() {
                set_in(task, "fields", k, v.clone());
                set_in(task, "revs", k, rev.clone());
            }
        } else {
            if !task["records"].is_array() {
                task["records"] = Value::Array(vec![]);
            }
            if let Value::Array(records) = &mut task["records"] {
                records.push(event["record"].clone());
            }
        }
    }

    /// Drops a project and every element that belongs to it.
    fn remove_project(&mut self, id: &Value, change: &mut Change) {
        self.list_mut("projects").retain(|p| p["id"] != *id);
        change.lists.insert("projects");
        for list in ["tasks", "claims", "docs", "memory"] {
            let before = self.list(list).len();
            self.list_mut(list).retain(|x| x["project"] != *id);
            if self.list(list).len() != before {
                change.lists.insert(list);
            }
        }
        if let Some(p) = id.as_str() {
            self.syncers.remove(p);
        }
    }

    /// The task an event names, by project and id.
    fn task_mut(&mut self, event: &Value) -> Option<&mut Value> {
        let (project, id) = (event["project"].clone(), event["id"].clone());
        self.list_mut("tasks")
            .iter_mut()
            .find(|t| t["project"] == project && t["id"] == id)
    }

    /// The session ids in `item` that turn blocked with it. A teammate's
    /// session (one with a `machine`) waits on them, not on this person.
    fn newly_blocked(&self, item: &Value) -> Vec<String> {
        if item["state"] != "blocked" || !item["machine"].is_null() {
            return vec![];
        }
        let before = self.list("sessions").iter().find(|s| s["id"] == item["id"]);
        if before.is_some_and(|s| s["state"] == "blocked") {
            return vec![];
        }
        item["id"]
            .as_str()
            .map(|id| vec![id.to_owned()])
            .unwrap_or_default()
    }

    /// The lists in a stable order, for comparing two mirrors whose events
    /// arrived in different orders than a fresh snapshot lists them.
    pub fn normalized(&self) -> Map<String, Value> {
        let mut out = Map::new();
        for name in LISTS {
            let mut items = self.list(name).to_vec();
            items.sort_by_key(|x| identity(name, x));
            out.insert((*name).to_owned(), Value::Array(items));
        }
        out
    }
}

/// What makes an element of `list` the same element.
fn identity(list: &str, x: &Value) -> String {
    let parts: &[&str] = match list {
        "channels" => &["/name"],
        "tasks" | "docs" => &["/project", "/id"],
        "claims" => &["/project", "/task"],
        "memory" => &["/project", "/entry/id"],
        _ => &["/id"],
    };
    parts
        .iter()
        .map(|p| x.pointer(p).map(ToString::to_string).unwrap_or_default())
        .collect::<Vec<_>>()
        .join("\u{1f}")
}

fn upsert(items: &mut Vec<Value>, item: Value, key: &[&str]) {
    let want: Vec<Option<&Value>> = key.iter().map(|p| item.pointer(p)).collect();
    let at = items
        .iter()
        .position(|x| key.iter().map(|p| x.pointer(p)).collect::<Vec<_>>() == want);
    match at {
        Some(i) => items[i] = item,
        None => items.push(item),
    }
}

/// Sets `object[map][key] = value`, making `map` an object if it is not one.
fn set_in(object: &mut Value, map: &str, key: &str, value: Value) {
    if !object[map].is_object() {
        object[map] = Value::Object(Map::new());
    }
    object[map][key] = value;
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn ev(kind: &str, fields: Value) -> Value {
        let mut v = fields;
        v["type"] = json!(kind);
        v
    }

    fn mirror() -> Mirror {
        Mirror::from_snapshot(&json!({"seq": 4, "projects": [{"id": "p1", "name": "a"}]}))
    }

    #[test]
    fn every_schema_event_has_a_rule_and_every_rule_an_event() {
        let schema: Value =
            serde_json::from_str(include_str!("../../../schema/dispatch.openrpc.json")).unwrap();
        let events: BTreeSet<&str> = schema["x-events"]
            .as_array()
            .unwrap()
            .iter()
            .map(|e| e["name"].as_str().unwrap())
            .collect();
        let rules: BTreeSet<&str> = RULES.iter().map(|r| r.event).collect();
        assert_eq!(events, rules);
    }

    #[test]
    fn events_apply_in_order_and_ones_the_snapshot_has_are_skipped() {
        let mut m = mirror();
        let added = ev("project.added", json!({"project": {"id": "p2"}}));
        assert!(m.apply(4, "project.added", &added).unwrap().is_empty());
        assert_eq!(
            m.apply(5, "project.added", &added).unwrap().lists,
            BTreeSet::from(["projects"])
        );
        m.apply(6, "project.removed", &json!({"id": "p1"})).unwrap();
        assert_eq!(m.list("projects"), [json!({"id": "p2"})]);
        assert_eq!(
            m.apply(8, "project.removed", &json!({"id": "p2"})),
            Err(MirrorError::Gap {
                expected: 7,
                got: 8
            })
        );
    }

    #[test]
    fn upserts_replace_by_key_and_unknown_events_only_count() {
        let mut m = mirror();
        m.apply(
            5,
            "terminal.started",
            &json!({"terminal": {"id": "t1", "state": "live"}}),
        )
        .unwrap();
        m.apply(
            6,
            "terminal.ended",
            &json!({"terminal": {"id": "t1", "state": "ended"}}),
        )
        .unwrap();
        assert_eq!(m.list("terminals"), [json!({"id": "t1", "state": "ended"})]);
        let c = m.apply(7, "widget.spun", &json!({})).unwrap();
        assert!(c.is_empty());
        assert_eq!((m.seq, m.unknown, m.recent.len()), (7, 1, 3));
    }

    #[test]
    fn tasks_take_fields_at_their_rev_and_records_in_order() {
        let mut m = mirror();
        let fields = json!({"project": "p1", "id": "t-1", "rev": 3, "actor": "x", "fields": {"title": "A", "status": "todo"}});
        m.apply(5, "task.created", &fields).unwrap();
        m.apply(
            6,
            "task.changed",
            &json!({"project": "p1", "id": "t-1", "rev": 4, "fields": {"status": "done"}}),
        )
        .unwrap();
        m.apply(
            7,
            "task.appended",
            &json!({"project": "p1", "id": "t-1", "record": {"seq": 4, "kind": "comment"}}),
        )
        .unwrap();
        let t = &m.list("tasks")[0];
        assert_eq!(t["fields"], json!({"title": "A", "status": "done"}));
        assert_eq!(t["revs"], json!({"title": 3, "status": 4}));
        assert_eq!(t["records"], json!([{"seq": 4, "kind": "comment"}]));
        m.apply(
            8,
            "task.removed",
            &json!({"project": "p1", "id": "t-1", "rev": 5}),
        )
        .unwrap();
        assert_eq!(m.list("tasks"), &[] as &[Value]);
    }

    #[test]
    fn claims_are_keyed_by_project_and_task() {
        let mut m = mirror();
        let claim = |h: &str| json!({"project": "p1", "claim": {"task": "t", "holder": h}});
        m.apply(5, "claim.granted", &claim("a")).unwrap();
        m.apply(6, "claim.granted", &claim("b")).unwrap();
        assert_eq!(m.list("claims").len(), 1);
        assert_eq!(
            m.list("claims"),
            [json!({"task": "t", "holder": "b", "project": "p1"})]
        );
        m.apply(
            7,
            "claim.released",
            &json!({"project": "p1", "task": "t", "holder": "b"}),
        )
        .unwrap();
        assert_eq!(m.list("claims"), &[] as &[Value]);
    }

    #[test]
    fn a_session_turning_blocked_is_reported_once() {
        let mut m = mirror();
        let s = |state: &str| json!({"session": {"id": "s1", "state": state}});
        assert_eq!(
            m.apply(5, "session.started", &s("working"))
                .unwrap()
                .newly_blocked,
            Vec::<String>::new()
        );
        assert_eq!(
            m.apply(6, "session.changed", &s("blocked"))
                .unwrap()
                .newly_blocked,
            ["s1"]
        );
        assert_eq!(
            m.apply(7, "session.changed", &s("blocked"))
                .unwrap()
                .newly_blocked,
            Vec::<String>::new()
        );
    }

    #[test]
    fn a_teammates_session_is_put_replaced_and_removed_and_never_rings() {
        let mut m = Mirror::from_snapshot(&json!({"seq": 4, "sessions": [
            {"id": "t1", "kind": "terminal", "state": "working"},
            {"id": "dev-a/s1", "kind": "agent", "state": "working", "machine": "m-a", "device": "dev-a"},
        ]}));
        let s = |id: &str, state: &str| {
            json!({"id": id, "session": {"id": id, "kind": "agent", "state": state,
                                         "machine": "m-a", "device": "dev-a"}})
        };
        // A change to one the snapshot had replaces it; blocked on her
        // machine is not waiting on this person.
        let c = m
            .apply(5, "session.teammate", &s("dev-a/s1", "blocked"))
            .unwrap();
        assert_eq!(c.newly_blocked, Vec::<String>::new());
        assert!(c.lists.contains("sessions"));
        assert_eq!(m.list("sessions").len(), 2);
        assert_eq!(m.list("sessions")[1]["state"], "blocked");
        // A new one is appended.
        m.apply(6, "session.teammate", &s("dev-a/s2", "working"))
            .unwrap();
        assert_eq!(m.list("sessions").len(), 3);
        assert_eq!(m.list("sessions")[2]["machine"], "m-a");
        // Without a session, it is gone; this machine's own are untouched.
        m.apply(7, "session.teammate", &json!({"id": "dev-a/s1"}))
            .unwrap();
        let ids: Vec<&str> = m
            .list("sessions")
            .iter()
            .map(|s| s["id"].as_str().unwrap())
            .collect();
        assert_eq!(ids, ["t1", "dev-a/s2"]);
    }

    #[test]
    fn a_board_reset_drops_the_projects_tasks_and_asks_for_a_snapshot() {
        let mut m = Mirror::from_snapshot(
            &json!({"seq": 1, "tasks": [{"project": "p1", "id": "a"}, {"project": "p2", "id": "b"}],
            "claims": [{"project": "p1", "task": "a"}]}),
        );
        let c = m
            .apply(2, "board.reset", &json!({"project": "p1"}))
            .unwrap();
        assert!(c.resnapshot);
        assert_eq!(m.list("tasks"), [json!({"project": "p2", "id": "b"})]);
        assert_eq!(m.list("claims"), &[] as &[Value]);
    }

    #[test]
    fn removing_a_project_drops_everything_of_it() {
        let mut m = Mirror::from_snapshot(&json!({"seq": 1,
            "projects": [{"id": "p1"}, {"id": "p2"}],
            "tasks": [{"project": "p1", "id": "a"}, {"project": "p2", "id": "b"}],
            "claims": [{"project": "p1", "task": "a"}],
            "docs": [{"project": "p1", "id": "d"}],
            "memory": [{"project": "p1", "entry": {"id": "m"}}, {"project": null, "entry": {"id": "n"}}]}));
        m.apply(2, "project.removed", &json!({"id": "p1"})).unwrap();
        assert_eq!(m.list("projects"), [json!({"id": "p2"})]);
        assert_eq!(m.list("tasks"), [json!({"project": "p2", "id": "b"})]);
        assert_eq!(m.list("claims"), &[] as &[Value]);
        assert_eq!(m.list("docs"), &[] as &[Value]);
        assert_eq!(
            m.list("memory"),
            [json!({"project": null, "entry": {"id": "n"}})]
        );
    }

    #[test]
    fn memory_is_keyed_by_project_and_entry() {
        let mut m = mirror();
        let e = |title: &str| json!({"project": "p1", "entry": {"id": "mem-1", "title": title}});
        m.apply(5, "memory.changed", &e("a")).unwrap();
        m.apply(6, "memory.changed", &e("b")).unwrap();
        assert_eq!(
            m.list("memory"),
            [json!({"project": "p1", "entry": {"id": "mem-1", "title": "b"}})]
        );
    }

    #[test]
    fn the_recent_events_are_bounded() {
        let mut m = mirror();
        for seq in 5..(5 + RECENT as u64 + 10) {
            m.apply(seq, "message.sent", &json!({"seq": seq})).unwrap();
        }
        assert_eq!(m.recent.len(), RECENT);
        assert_eq!(
            m.recent.back().unwrap()["seq"],
            json!(5 + RECENT as u64 + 9)
        );
    }
}
