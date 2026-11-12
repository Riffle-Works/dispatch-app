//! Teammates' sessions, kept apart from this machine's.
//!
//! A teammate's session comes from another person's core, through a shared
//! board, so nothing in it decides what it is. The mirror keeps teammates'
//! sessions in their own list and marks each `remote: true` itself; a
//! `session.teammate` event can only add, change or remove an entry there,
//! never one of this machine's sessions. A teammate's session without the
//! `device` that published it is not kept.

use serde_json::Value;

use crate::mirror::{Mirror, upsert};

/// The mirror's list of teammates' sessions.
pub const LIST: &str = "teammates";

/// A teammate's session as the mirror keeps it, or none when it lacks an
/// `id` or the `device` that published it.
fn admit(item: &Value) -> Option<Value> {
    let fields = item.as_object()?;
    fields.get("id")?.as_str()?;
    fields.get("device")?.as_str()?;
    let mut fields = fields.clone();
    fields.insert("remote".into(), Value::Bool(true));
    Some(Value::Object(fields))
}

/// Drop a `remote` mark from one of this machine's sessions: only the
/// mirror says what is remote.
pub(crate) fn unmark(item: &mut Value) {
    if let Value::Object(fields) = item {
        fields.remove("remote");
    }
}

/// Split a snapshot's sessions into this machine's and teammates'. The core
/// gives a teammate's session its `machine` and `device` and never gives
/// its own sessions either.
pub(crate) fn split(sessions: &Value) -> (Vec<Value>, Vec<Value>) {
    let mut mine = Vec::new();
    let mut theirs = Vec::new();
    for item in sessions.as_array().into_iter().flatten() {
        if item["machine"].is_null() && item["device"].is_null() {
            let mut item = item.clone();
            unmark(&mut item);
            mine.push(item);
        } else if let Some(item) = admit(item) {
            theirs.push(item);
        }
    }
    (mine, theirs)
}

/// What `session.open` should do with a session id.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Open {
    /// One of this machine's sessions, in this terminal.
    Terminal(String),
    /// One of this machine's sessions with no terminal (it joined through the MCP).
    NoTerminal,
    /// A teammate's session, on the machine it says: never opened here.
    Teammate { machine: Option<String> },
    /// No session has this id.
    Unknown,
}

impl Mirror {
    /// Apply `session.teammate` to the teammates list only. Answers whether
    /// the list changed.
    pub(crate) fn apply_teammate(&mut self, event: &Value) -> bool {
        let Some(id) = event["id"].as_str() else {
            return false;
        };
        let list = self.list_mut(LIST);
        match event.get("session").filter(|s| !s.is_null()) {
            Some(item) => {
                let Some(item) = admit(item).filter(|i| i["id"] == id) else {
                    return false;
                };
                upsert(list, item, &["/id"]);
            }
            None => list.retain(|x| x["id"] != id),
        }
        true
    }

    /// What opening the session `id` does. This machine's sessions are
    /// looked up first and only among themselves; a teammate's session never
    /// opens a terminal, whatever it carries.
    pub fn open_target(&self, id: &str) -> Open {
        if let Some(s) = self.list("sessions").iter().find(|s| s["id"] == id) {
            return match s["terminal"].as_str() {
                Some(t) => Open::Terminal(t.to_owned()),
                None => Open::NoTerminal,
            };
        }
        match self.list(LIST).iter().find(|s| s["id"] == id) {
            Some(s) => Open::Teammate {
                machine: s["machine"].as_str().map(str::to_owned),
            },
            None => Open::Unknown,
        }
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn mirror() -> Mirror {
        Mirror::from_snapshot(&json!({"seq": 4, "sessions": [
            {"id": "t1", "kind": "terminal", "state": "working", "terminal": "t1"},
            {"id": "dev-a/s1", "kind": "agent", "state": "working", "machine": "m-a", "device": "dev-a"},
            {"id": "dev-b/s9", "kind": "agent", "state": "working", "machine": "m-b"},
        ]}))
    }

    fn theirs(id: &str, state: &str) -> Value {
        json!({"id": id, "session": {"id": id, "kind": "agent", "state": state,
                                     "machine": "m-a", "device": "dev-a", "terminal": "t1"}})
    }

    fn ids(m: &Mirror, list: &str) -> Vec<String> {
        m.list(list)
            .iter()
            .map(|s| s["id"].as_str().unwrap().to_owned())
            .collect()
    }

    #[test]
    fn a_snapshots_teammates_are_kept_apart_and_marked_by_the_mirror() {
        let m = mirror();
        assert_eq!(ids(&m, "sessions"), ["t1"]);
        // The one without a device is not kept.
        assert_eq!(ids(&m, LIST), ["dev-a/s1"]);
        assert_eq!(m.list(LIST)[0]["remote"], true);
        assert!(m.list("sessions")[0].get("remote").is_none());
    }

    #[test]
    fn a_teammates_session_is_put_replaced_and_removed_and_never_rings() {
        let mut m = mirror();
        let c = m
            .apply(5, "session.teammate", &theirs("dev-a/s1", "blocked"))
            .unwrap();
        assert_eq!(c.newly_blocked, Vec::<String>::new());
        assert!(c.lists.contains(LIST));
        assert_eq!(m.list(LIST)[0]["state"], "blocked");
        m.apply(6, "session.teammate", &theirs("dev-a/s2", "working"))
            .unwrap();
        assert_eq!(ids(&m, LIST), ["dev-a/s1", "dev-a/s2"]);
        m.apply(7, "session.teammate", &json!({"id": "dev-a/s1"}))
            .unwrap();
        assert_eq!(ids(&m, LIST), ["dev-a/s2"]);
        assert_eq!(ids(&m, "sessions"), ["t1"]);
    }

    #[test]
    fn a_teammate_event_never_touches_this_machines_sessions() {
        let mut m = mirror();
        let local = m.list("sessions").to_vec();
        // Put under a local session's id: kept as a teammate's, apart.
        m.apply(5, "session.teammate", &theirs("t1", "blocked"))
            .unwrap();
        assert_eq!(m.list("sessions"), local.as_slice());
        assert_eq!(ids(&m, LIST), ["dev-a/s1", "t1"]);
        // Remove under a local session's id: only the teammate's goes.
        m.apply(6, "session.teammate", &json!({"id": "t1"}))
            .unwrap();
        assert_eq!(m.list("sessions"), local.as_slice());
        assert_eq!(ids(&m, LIST), ["dev-a/s1"]);
        // A session whose id differs from the event's is refused.
        let mut odd = theirs("dev-a/s3", "working");
        odd["session"]["id"] = json!("t1");
        m.apply(7, "session.teammate", &odd).unwrap();
        assert_eq!(ids(&m, LIST), ["dev-a/s1"]);
    }

    #[test]
    fn a_teammate_session_without_its_device_is_ignored() {
        let mut m = mirror();
        let mut item = theirs("dev-a/s5", "working");
        item["session"].as_object_mut().unwrap().remove("device");
        let c = m.apply(5, "session.teammate", &item).unwrap();
        assert!(!c.lists.contains(LIST));
        assert_eq!(ids(&m, LIST), ["dev-a/s1"]);
    }

    #[test]
    fn a_blocked_teammate_session_never_opens_a_terminal() {
        let mut m = mirror();
        // It names a terminal and claims to be blocked; it is still theirs.
        m.apply(5, "session.teammate", &theirs("dev-a/s1", "blocked"))
            .unwrap();
        assert_eq!(
            m.open_target("dev-a/s1"),
            Open::Teammate {
                machine: Some("m-a".into())
            }
        );
        // Under a local id, the local session is the one opened.
        m.apply(6, "session.teammate", &theirs("t1", "blocked"))
            .unwrap();
        assert_eq!(m.open_target("t1"), Open::Terminal("t1".into()));
        assert_eq!(m.open_target("nope"), Open::Unknown);
    }
}
