//! The Overseer as its person sees it: the open conversation and its lines,
//! what waits on them (`overseer.attention`'s items), whether the Overseer
//! is willing, and who leads each shared project.
//!
//! None of it is in the core's snapshot. The feed reads it whole after each
//! snapshot and again after events that may change it (`read`); in between,
//! `overseer.changed`, `overseer.line` and `overseer.flagged` apply to it
//! directly, so a line or a flag shows at once.

use serde_json::{Value, json};

use crate::mirror::upsert;

/// What the model keeps of the Overseer.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Overseer {
    /// The open conversation (the latest not ended), or null.
    pub conversation: Value,
    /// Its lines, oldest first, each `{n, role, text, delivered, atMs}`.
    pub lines: Vec<Value>,
    /// What waits on the person, as `overseer.attention` lists `items`.
    pub items: Vec<Value>,
    /// Whether the Overseer is on (`overseer.status`), or null when unknown.
    pub willing: Value,
    /// `overseer.leads`'s projects: who leads each, and whom a server named.
    pub leads: Vec<Value>,
    /// This core's machine id, to tell its own lead from another's.
    pub machine: Value,
}

/// Events after which the feed reads the Overseer again: they may add or
/// answer what waits, start a conversation, or change who leads.
pub fn rereads_after(kind: &str) -> bool {
    kind.starts_with("overseer.")
        || matches!(
            kind,
            "run.changed" | "run.started" | "message.sent" | "team.departure" | "lead.changed"
        )
}

/// Reads the Overseer whole through `call` (a core method by name). A read
/// the core refuses leaves that part empty: no conversation is open, or this
/// build of the core has no Overseer.
pub fn read(call: impl Fn(&str) -> Option<Value>) -> Value {
    let transcript = call("overseer.conversation").unwrap_or(Value::Null);
    let attention = call("overseer.attention").unwrap_or(Value::Null);
    let status = call("overseer.status").unwrap_or(Value::Null);
    let leads = call("overseer.leads").unwrap_or(Value::Null);
    let me = call("machine.whoami").unwrap_or(Value::Null);
    json!({
        "conversation": transcript["conversation"],
        "lines": transcript["lines"].as_array().cloned().unwrap_or_default(),
        "items": attention["items"].as_array().cloned().unwrap_or_default(),
        "willing": status["willing"],
        "leads": leads["projects"].as_array().cloned().unwrap_or_default(),
        "machine": me["id"],
    })
}

impl Overseer {
    /// Takes what `read` answered, whole.
    pub fn replace(&mut self, read: &Value) {
        let list = |k: &str| read[k].as_array().cloned().unwrap_or_default();
        *self = Overseer {
            conversation: read["conversation"].clone(),
            lines: list("lines"),
            items: list("items"),
            willing: read["willing"].clone(),
            leads: list("leads"),
            machine: read["machine"].clone(),
        };
    }

    /// `overseer.changed`: the conversation shown changes. A new one replaces
    /// an ended or missing one (its lines come with the next read); an ended
    /// one other than the shown one changes nothing.
    pub fn changed(&mut self, event: &Value) -> bool {
        let c = &event["conversation"];
        if c["id"].is_null() {
            return false;
        }
        if c["id"] == self.conversation["id"] {
            self.conversation = c.clone();
            return true;
        }
        let shown_open = !self.conversation.is_null() && self.conversation["state"] != "ended";
        if shown_open || c["state"] == "ended" {
            return false;
        }
        self.conversation = c.clone();
        self.lines.clear();
        true
    }

    /// `overseer.line`: a line of the shown conversation, once.
    pub fn line(&mut self, event: &Value) -> bool {
        if event["conversation"] != self.conversation["id"] || self.conversation.is_null() {
            return false;
        }
        let line = &event["line"];
        let Some(n) = line["n"].as_u64() else {
            return false;
        };
        if self.lines.iter().any(|l| l["n"].as_u64() >= Some(n)) {
            return false;
        }
        self.lines.push(line.clone());
        true
    }

    /// `overseer.flagged`: something new waits on the person. Answers the
    /// item, for the app to ring: the core flags each thing once, and a read
    /// may list it before its flag arrives.
    pub fn flagged(&mut self, event: &Value) -> Option<Value> {
        let item = event.get("item").filter(|i| i["item"].is_string())?;
        upsert(&mut self.items, item.clone(), &["/item"]);
        Some(item.clone())
    }

    /// What mods read through `overseer()`.
    pub fn to_json(&self) -> Value {
        json!({
            "conversation": self.conversation,
            "lines": self.lines,
            "items": self.items,
            "willing": self.willing,
            "leads": self.leads,
            "machine": self.machine,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn conv(id: &str, state: &str) -> Value {
        json!({"id": id, "state": state})
    }

    fn line(n: u64, role: &str) -> Value {
        json!({"n": n, "role": role, "text": format!("line {n}"), "delivered": true, "atMs": 0})
    }

    fn shown(id: &str) -> Overseer {
        let mut o = Overseer::default();
        o.replace(&json!({"conversation": conv(id, "idle"), "lines": [line(1, "user")]}));
        o
    }

    #[test]
    fn lines_of_the_shown_conversation_append_once_in_order() {
        let mut o = shown("o-1");
        assert!(o.line(&json!({"conversation": "o-1", "line": line(2, "assistant")})));
        assert!(!o.line(&json!({"conversation": "o-1", "line": line(2, "assistant")})));
        assert!(!o.line(&json!({"conversation": "o-1", "line": line(1, "user")})));
        assert!(!o.line(&json!({"conversation": "o-2", "line": line(3, "user")})));
        let ns: Vec<u64> = o.lines.iter().map(|l| l["n"].as_u64().unwrap()).collect();
        assert_eq!(ns, [1, 2]);
    }

    #[test]
    fn a_new_conversation_replaces_only_an_ended_or_missing_one() {
        let mut o = shown("o-1");
        assert!(!o.changed(&json!({"conversation": conv("o-2", "idle")})));
        assert!(o.changed(&json!({"conversation": conv("o-1", "thinking")})));
        assert_eq!(o.conversation["state"], "thinking");
        assert!(o.changed(&json!({"conversation": conv("o-1", "ended")})));
        assert!(!o.changed(&json!({"conversation": conv("o-3", "ended")})));
        assert!(o.changed(&json!({"conversation": conv("o-2", "idle")})));
        assert_eq!(o.conversation["id"], "o-2");
        assert_eq!(
            o.lines,
            Vec::<Value>::new(),
            "the old conversation's lines go"
        );
        let mut none = Overseer::default();
        assert!(none.changed(&json!({"conversation": conv("o-9", "idle")})));
    }

    #[test]
    fn a_flag_rings_even_when_a_read_listed_it_first_and_is_kept_by_item() {
        let mut o = Overseer::default();
        let flag = |todo: &str| {
            json!({"item": {"item": "g-1", "kind": "gate", "todo": todo,
                                                 "choices": ["approve", "deny"], "method": "gate.answer", "atMs": 1}})
        };
        o.replace(&json!({"items": [flag("a")["item"]]}));
        assert_eq!(o.flagged(&flag("b")).unwrap()["todo"], "b");
        assert_eq!(o.items.len(), 1);
        assert_eq!(o.items[0]["todo"], "b");
        assert_eq!(o.flagged(&json!({"item": {"kind": "gate"}})), None);
    }

    #[test]
    fn a_read_takes_every_part_and_a_refused_one_is_empty() {
        let read = read(|method| match method {
            "overseer.conversation" => {
                Some(json!({"conversation": conv("o-1", "idle"), "lines": [line(1, "user")]}))
            }
            "overseer.attention" => {
                Some(json!({"gates": [], "reviews": [], "items": [{"item": "r-1"}]}))
            }
            "overseer.status" => Some(json!({"willing": true})),
            _ => None,
        });
        let mut o = Overseer::default();
        o.replace(&read);
        assert_eq!(o.conversation["id"], "o-1");
        assert_eq!((o.lines.len(), o.items.len()), (1, 1));
        assert_eq!(o.willing, json!(true));
        assert_eq!(o.leads, Vec::<Value>::new());
        assert!(o.machine.is_null());
    }
}
