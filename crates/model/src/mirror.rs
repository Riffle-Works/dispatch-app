//! The app's copy of the core's state, kept in step by snapshot-then-events.
//!
//! Pure: it takes a snapshot and events and says what changed, so it tests
//! without a socket. Each element is kept as the JSON the core sent, unknown
//! fields included, because mods read it as JSON and the core's outputs only
//! grow. How each event changes the snapshot is the `RULES` table, one row per
//! row of the schema's `x-events[].apply` prose.

use std::collections::{BTreeSet, VecDeque};

use serde_json::{Map, Value};

use crate::overseer::Overseer;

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
    "followups",
    "watches",
];

/// The name mail moving goes by in `Change::lists` (see `Op::Mail`).
pub const MAIL: &str = "mail";

/// The name a change to the Overseer goes by in `Change::lists`.
pub const OVERSEER: &str = "overseer";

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
    /// `session.teammate`: put the event's `session` in the teammates list
    /// (kept apart from this machine's sessions), or remove the teammate's
    /// session whose `id` matches when it has none. See `teammates`.
    Teammate,
    /// Remove the elements of `list` whose key (`elem` paths) equals the event's (`event` paths).
    Remove {
        list: &'static str,
        elem: &'static [&'static str],
        event: &'static [&'static str],
    },
    /// `run.security`: set the event's `security` on the run whose `id` is the
    /// event's `run`, leaving the rest of the run as it was.
    RunSecurity,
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
    /// `overseer.changed`: the conversation shown may change. See `overseer`.
    OverseerChanged,
    /// `overseer.line`: a line of the shown conversation.
    OverseerLine,
    /// `overseer.flagged`: something new waits on the person.
    OverseerFlagged,
    /// `message.sent`, `delivery.changed`: mail moved. Not in the snapshot;
    /// `mail` counts it so mods that read the inbox read it again at once.
    Mail,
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
    // The host serves an agent's browser itself; nothing to mirror.
    Rule {
        event: "browser.asked",
        op: Op::Nothing,
    },
    Rule {
        event: "channel.changed",
        op: Op::Upsert {
            list: "channels",
            item: "/channel",
            key: &["/name"],
        },
    },
    // Not in the snapshot: whoever shows imports reads `chat.imported` again.
    Rule {
        event: "chat.importsChanged",
        op: Op::Nothing,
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
    // Collections (labels, people, cycles) are not mirrored yet; a panel
    // that needs one calls `collection.list`.
    Rule {
        event: "collection.changed",
        op: Op::Nothing,
    },
    Rule {
        event: "connection.changed",
        op: Op::Nothing,
    },
    Rule {
        event: "delivery.changed",
        op: Op::Mail,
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
        event: "followup.changed",
        op: Op::Upsert {
            list: "followups",
            item: "/followup",
            key: ID,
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
    // The Linear panel follows an import's progress itself.
    Rule {
        event: "linear.import.progress",
        op: Op::Nothing,
    },
    Rule {
        event: "link.refused",
        op: Op::Nothing,
    },
    // Not in the snapshot: whoever shows it reads `machine.status`, then follows this.
    Rule {
        event: "machine.status",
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
        op: Op::Mail,
    },
    Rule {
        event: "notification.changed",
        op: Op::Nothing,
    },
    Rule {
        event: "notification.desktop",
        op: Op::Nothing,
    },
    Rule {
        event: "notification.phone",
        op: Op::Nothing,
    },
    Rule {
        event: "overseer.action",
        op: Op::Nothing,
    },
    Rule {
        event: "overseer.changed",
        op: Op::OverseerChanged,
    },
    Rule {
        event: "overseer.flagged",
        op: Op::OverseerFlagged,
    },
    Rule {
        event: "overseer.line",
        op: Op::OverseerLine,
    },
    // The webview shows the reply in progress itself; nothing to mirror.
    Rule {
        event: "overseer.typing",
        op: Op::Nothing,
    },
    Rule {
        event: "overseer.reported",
        op: Op::Nothing,
    },
    // Task requests are read with `overseer.requests` when shown.
    Rule {
        event: "overseer.request",
        op: Op::Nothing,
    },
    Rule {
        event: "personal.changed",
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
        event: "project.changed",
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
        event: "run.security",
        op: Op::RunSecurity,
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
    // Files and task lists are read with `session.files` and `session.plan`.
    Rule {
        event: "session.fileShared",
        op: Op::Nothing,
    },
    Rule {
        event: "session.planChanged",
        op: Op::Nothing,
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
        op: Op::Teammate,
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
    // A watch is replaced whole; an ended one stays until the next snapshot.
    Rule {
        event: "watch.changed",
        op: Op::Upsert {
            list: "watches",
            item: "/watch",
            key: ID,
        },
    },
    Rule {
        event: "watch.fired",
        op: Op::Upsert {
            list: "watches",
            item: "/watch",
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

/// What one event did to an element of a list, by position, in the order done.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Edit {
    /// The element at `at` was replaced, or appended when `at` was the length.
    Put { list: &'static str, at: usize },
    /// The elements at `at` (ascending, as before the event) were removed.
    Gone { list: &'static str, at: Vec<usize> },
}

/// What one event did to the model.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Change {
    /// The lists that changed.
    pub lists: BTreeSet<&'static str>,
    /// What changed in them. Empty when a list named above kept its elements.
    pub edits: Vec<Edit>,
    /// Sessions that were not blocked before this event and are now.
    pub newly_blocked: Vec<String>,
    /// What the Overseer flagged for the person with this event, new to them.
    pub newly_flagged: Vec<Value>,
    /// The core asked for a fresh snapshot (`board.reset`).
    pub resnapshot: bool,
}

impl Change {
    pub fn is_empty(&self) -> bool {
        self.lists.is_empty()
            && self.newly_blocked.is_empty()
            && self.newly_flagged.is_empty()
            && !self.resnapshot
    }

    pub fn merge(&mut self, other: Change) {
        self.lists.extend(other.lists);
        self.edits.extend(other.edits);
        self.newly_blocked.extend(other.newly_blocked);
        self.newly_flagged.extend(other.newly_flagged);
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
    /// Mail events applied (`Op::Mail`): a change says the inbox moved.
    pub mail: u64,
    /// The Overseer's conversation and what waits on the person; not in the
    /// snapshot (see `overseer`).
    pub overseer: Overseer,
    /// The logs of runs a mod follows; not in the snapshot (see `run_logs`).
    pub run_logs: crate::run_logs::RunLogs,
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
        let (mine, theirs) = crate::teammates::split(&lists["sessions"]);
        lists.insert("sessions".into(), Value::Array(mine));
        lists.insert(crate::teammates::LIST.into(), Value::Array(theirs));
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

    pub(crate) fn list_mut(&mut self, name: &str) -> &mut Vec<Value> {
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
                let mut item = item.clone();
                if list == "sessions" {
                    change.newly_blocked = self.newly_blocked(&item);
                    crate::teammates::unmark(&mut item);
                }
                self.put(list, item, key, &mut change);
            }
            Op::Teammate => self.apply_teammate(event, &mut change),
            Op::Remove {
                list,
                elem,
                event: at,
            } => {
                let want: Vec<Option<&Value>> = at.iter().map(|p| event.pointer(p)).collect();
                self.remove(list, &mut change, |x| {
                    elem.iter().map(|p| x.pointer(p)).collect::<Vec<_>>() == want
                });
                change.lists.insert(list);
            }
            Op::RunSecurity => self.apply_run_security(event, &mut change),
            Op::Memory => {
                let item =
                    serde_json::json!({ "project": event["project"], "entry": event["entry"] });
                self.put("memory", item, &["/project", "/entry/id"], &mut change);
            }
            Op::ClaimGranted => self.apply_claim_granted(event, &mut change),
            Op::TaskCreated | Op::TaskChanged | Op::TaskAppended => {
                self.apply_task(rule.op, event, &mut change);
                change.lists.insert("tasks");
            }
            Op::BoardReset => self.reset_board(&event["project"], &mut change),
            Op::ProjectRemoved => self.remove_project(&event["id"], &mut change),
            Op::SyncRole => {
                if let Some(p) = event["project"].as_str() {
                    self.syncers.insert(p.to_owned(), event["syncer"].clone());
                }
            }
            Op::OverseerChanged => {
                if self.overseer.changed(event) {
                    change.lists.insert(OVERSEER);
                }
            }
            Op::OverseerLine => {
                if self.overseer.line(event) {
                    change.lists.insert(OVERSEER);
                }
            }
            Op::OverseerFlagged => {
                change.lists.insert(OVERSEER);
                change.newly_flagged.extend(self.overseer.flagged(event));
            }
            Op::Mail => {
                self.mail += 1;
                change.lists.insert(MAIL);
            }
            Op::Nothing => {}
        }
        Ok(change)
    }

    /// Upserts `item` into `list` and notes it in `change`.
    pub(crate) fn put(
        &mut self,
        list: &'static str,
        item: Value,
        key: &[&str],
        change: &mut Change,
    ) {
        let at = upsert(self.list_mut(list), item, key);
        change.lists.insert(list);
        change.edits.push(Edit::Put { list, at });
    }

    /// Removes the elements of `list` that `goes` picks and notes them in
    /// `change.edits`. Whether there were any.
    pub(crate) fn remove(
        &mut self,
        list: &'static str,
        change: &mut Change,
        goes: impl Fn(&Value) -> bool,
    ) -> bool {
        let mut gone = vec![];
        let mut at = 0;
        self.list_mut(list).retain(|x| {
            let go = goes(x);
            if go {
                gone.push(at);
            }
            at += 1;
            !go
        });
        let any = !gone.is_empty();
        if any {
            change.edits.push(Edit::Gone { list, at: gone });
        }
        any
    }

    /// `claim.granted`: the claim with its `project`, if it is one.
    fn apply_claim_granted(&mut self, event: &Value, change: &mut Change) {
        let mut claim = event["claim"].clone();
        let Value::Object(fields) = &mut claim else {
            return;
        };
        fields.insert("project".into(), event["project"].clone());
        self.put("claims", claim, &["/project", "/task"], change);
    }

    /// `run.security`: the pass on the run it names, if that run is here.
    fn apply_run_security(&mut self, event: &Value, change: &mut Change) {
        let runs = self.list_mut("runs");
        let Some(at) = runs.iter().position(|r| r["id"] == event["run"]) else {
            return;
        };
        let Value::Object(run) = &mut runs[at] else {
            return;
        };
        run.insert("security".into(), event["security"].clone());
        change.lists.insert("runs");
        change.edits.push(Edit::Put { list: "runs", at });
    }

    /// `task.created`, `task.changed` and `task.appended`.
    fn apply_task(&mut self, op: Op, event: &Value, change: &mut Change) {
        if op == Op::TaskCreated {
            let rev = event["rev"].clone();
            let fields = event["fields"].as_object().cloned().unwrap_or_default();
            let revs: Map<String, Value> =
                fields.keys().map(|k| (k.clone(), rev.clone())).collect();
            let task = serde_json::json!({
                "project": event["project"],
                "id": event["id"],
                "key": event["key"],
                "fields": fields,
                "revs": revs,
                "records": [],
                "pending": false,
            });
            self.put("tasks", task, &["/project", "/id"], change);
            return;
        }
        let tasks = self.list_mut("tasks");
        let Some(at) = tasks
            .iter()
            .position(|t| t["project"] == event["project"] && t["id"] == event["id"])
        else {
            return;
        };
        let task = &mut tasks[at];
        change.edits.push(Edit::Put { list: "tasks", at });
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

    /// `board.reset`: drops the project's tasks and claims and asks for a snapshot.
    fn reset_board(&mut self, project: &Value, change: &mut Change) {
        for list in ["tasks", "claims"] {
            self.remove(list, change, |x| x["project"] == *project);
            change.lists.insert(list);
        }
        change.resnapshot = true;
    }

    /// Drops a project and every element that belongs to it.
    fn remove_project(&mut self, id: &Value, change: &mut Change) {
        self.remove("projects", change, |p| p["id"] == *id);
        change.lists.insert("projects");
        for list in ["tasks", "claims", "docs", "memory"] {
            if self.remove(list, change, |x| x["project"] == *id) {
                change.lists.insert(list);
            }
        }
        if let Some(p) = id.as_str() {
            self.syncers.remove(p);
        }
    }

    /// The session ids in `item` that turn blocked with it. Only this
    /// machine's sessions come here; a teammate's waits on its own person.
    fn newly_blocked(&self, item: &Value) -> Vec<String> {
        if item["state"] != "blocked" {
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
        for name in LISTS.iter().chain(&[crate::teammates::LIST]) {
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

/// Replaces the element with `item`'s key, or appends it. Answers where it is.
pub(crate) fn upsert(items: &mut Vec<Value>, item: Value, key: &[&str]) -> usize {
    let want: Vec<Option<&Value>> = key.iter().map(|p| item.pointer(p)).collect();
    let at = items
        .iter()
        .position(|x| key.iter().map(|p| x.pointer(p)).collect::<Vec<_>>() == want)
        .unwrap_or(items.len());
    if at == items.len() {
        items.push(item);
    } else {
        items[at] = item;
    }
    at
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
    fn a_followup_change_replaces_it_by_id() {
        let mut m = mirror();
        let f = |state: &str| json!({"id": "f-1", "followup": {"id": "f-1", "state": state}});
        m.apply(5, "followup.changed", &f("open")).unwrap();
        let change = m.apply(6, "followup.changed", &f("done")).unwrap();
        assert_eq!(change.lists, BTreeSet::from(["followups"]));
        assert_eq!(m.list("followups"), [json!({"id": "f-1", "state": "done"})]);
    }

    #[test]
    fn a_watch_change_or_firing_replaces_it_by_id() {
        let mut m = mirror();
        let w = |state: &str, fired: u32| json!({"watch": {"id": "w-1", "state": state, "fired": fired}, "text": "ok", "atMs": 1});
        m.apply(5, "watch.changed", &w("asking", 0)).unwrap();
        let change = m.apply(6, "watch.fired", &w("active", 1)).unwrap();
        assert_eq!(change.lists, BTreeSet::from(["watches"]));
        assert_eq!(
            m.list("watches"),
            [json!({"id": "w-1", "state": "active", "fired": 1})]
        );
    }

    #[test]
    fn a_security_pass_replaces_only_its_runs_security() {
        let mut m = Mirror::from_snapshot(&json!({"seq": 4, "runs": [
            {"id": "r-1", "state": "ready", "security": null},
            {"id": "r-2", "state": "working"},
        ]}));
        let pass = json!({"status": "done", "findings": [{"severity": "high"}]});
        let change = m
            .apply(
                5,
                "run.security",
                &json!({"run": "r-1", "project": "p", "task": "t", "security": pass}),
            )
            .unwrap();
        assert_eq!(change.lists, BTreeSet::from(["runs"]));
        assert_eq!(
            m.list("runs"),
            [
                json!({"id": "r-1", "state": "ready", "security": pass}),
                json!({"id": "r-2", "state": "working"}),
            ]
        );
        let change = m
            .apply(6, "run.security", &json!({"run": "r-9", "security": pass}))
            .unwrap();
        assert!(change.is_empty());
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
    fn a_changed_project_replaces_its_row() {
        let mut m = mirror();
        m.apply(
            5,
            "project.added",
            &json!({"project": {"id": "p2", "name": "web"}}),
        )
        .unwrap();
        let change = m
            .apply(
                6,
                "project.changed",
                &json!({"project": {"id": "p2", "name": "web", "parent": "p1"}}),
            )
            .unwrap();
        assert_eq!(change.lists, BTreeSet::from(["projects"]));
        assert!(
            m.list("projects")
                .contains(&json!({"id": "p2", "name": "web", "parent": "p1"}))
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
        let fields = json!({"project": "p1", "id": "t-1", "rev": 3, "actor": "x", "key": "P-1", "fields": {"title": "A", "status": "todo"}});
        m.apply(5, "task.created", &fields).unwrap();
        assert_eq!(m.list("tasks")[0]["key"], "P-1");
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

    #[test]
    fn mail_events_count_and_say_the_inbox_moved() {
        let mut m = Mirror::from_snapshot(&json!({"seq": 1}));
        let c = m
            .apply(2, "message.sent", &json!({"message": {"id": "m-1"}}))
            .unwrap();
        assert!(c.lists.contains(MAIL));
        let c = m
            .apply(3, "delivery.changed", &json!({"delivery": {"id": "d-1"}}))
            .unwrap();
        assert!(c.lists.contains(MAIL));
        assert_eq!(m.mail, 2);
    }
}
