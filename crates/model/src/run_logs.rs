//! The logs of the runs a mod is looking at. A run's log is not in the
//! snapshot: the feed asks `run.log` for it when a mod first asks, and the
//! core then streams each new entry as a `run.entry` notification on the same
//! connection. The model keeps each followed run's entries, in order, once
//! each.

use std::collections::BTreeMap;

use serde_json::Value;

/// What `Change::lists` names when a run's log changed.
pub const RUN_LOGS: &str = "runLogs";

#[derive(Debug, Clone, Default, PartialEq)]
pub struct RunLogs {
    /// Each followed run's entries, oldest first, by run id.
    pub logs: BTreeMap<String, Vec<Value>>,
}

impl RunLogs {
    /// Replaces a run's log with a fresh `run.log` answer's `entries`.
    pub fn replace(&mut self, run: &str, answer: &Value) {
        let entries = answer["entries"].as_array().cloned().unwrap_or_default();
        self.logs.insert(run.to_owned(), entries);
    }

    /// Adds one `run.entry` notification's entry. Returns whether the log
    /// changed: an entry of a run nobody follows, or one already held (by
    /// its `n`), changes nothing.
    pub fn push(&mut self, params: &Value) -> bool {
        let (Some(run), Some(entry)) = (params["run"].as_str(), params.get("entry")) else {
            return false;
        };
        let Some(log) = self.logs.get_mut(run) else {
            return false;
        };
        // The core sends a run's entries in order, so a repeat is never newer
        // than the last one held; checking only that keeps each push cheap.
        let n = entry["n"].as_u64();
        if n.is_some() && log.last().and_then(|e| e["n"].as_u64()) >= n {
            return false;
        }
        log.push(entry.clone());
        true
    }

    /// One run's entries, as `run_log` answers them; null when not read yet.
    pub fn get_json(&self, run: &str) -> Value {
        self.logs
            .get(run)
            .map_or(Value::Null, |v| Value::Array(v.clone()))
    }

    /// The logs as mods read them: entries by run id.
    pub fn to_json(&self) -> serde_json::Map<String, Value> {
        self.logs
            .iter()
            .map(|(k, v)| (k.clone(), Value::Array(v.clone())))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_followed_runs_entries_arrive_in_order_once_each() {
        let mut logs = RunLogs::default();
        let entry = |n: u64, text: &str| json!({"run": "r-1", "entry": {"n": n, "kind": "assistant", "text": text}});
        assert!(!logs.push(&entry(1, "not followed yet")));
        logs.replace(
            "r-1",
            &json!({"entries": [{"n": 1, "kind": "system", "text": "dispatched"}]}),
        );
        assert!(logs.push(&entry(2, "Reading the task.")));
        assert!(
            !logs.push(&entry(2, "Reading the task.")),
            "a repeat changes nothing"
        );
        assert!(!logs.push(&json!({"run": "r-2", "entry": {"n": 1}})));
        let texts: Vec<&str> = logs.logs["r-1"]
            .iter()
            .map(|e| e["text"].as_str().unwrap())
            .collect();
        assert_eq!(texts, ["dispatched", "Reading the task."]);
        assert_eq!(logs.to_json()["r-1"].as_array().unwrap().len(), 2);
    }
}
