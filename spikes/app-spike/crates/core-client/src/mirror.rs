//! A copy of the core's state kept in step by snapshot-then-events.
//!
//! Pure: it takes a snapshot and events and returns what changed, so it tests
//! without a socket. Each event's apply rule is the one written in the schema's
//! `x-events[].apply`; that rule is prose, so it is written by hand here.

use crate::{Event, EventsSubscribeResult, Project};

#[derive(Debug, Clone, PartialEq)]
pub enum MirrorError {
    /// An event arrived out of order: subscribe again for a fresh snapshot.
    Gap { expected: u64, got: u64 },
}

/// A session as the stub core reports it. Phase 3 adds sessions to the real
/// schema; until then this is written by hand and not generated.
#[derive(Debug, Clone, PartialEq, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub id: String,
    pub label: String,
    pub agent: String,
    pub status: String,
    pub turns: u64,
    pub cost_usd: f64,
    pub last_line: String,
    pub updated_at_ms: u64,
}

#[derive(Debug, Clone, Default)]
pub struct Mirror {
    pub seq: u64,
    pub projects: Vec<Project>,
    pub sessions: Vec<Session>,
    /// Event types this build does not know; counted, not fatal.
    pub unknown: u64,
}

impl Mirror {
    pub fn from_snapshot(s: EventsSubscribeResult) -> Self {
        Mirror { seq: s.seq, projects: s.projects, sessions: vec![], unknown: 0 }
    }

    /// A snapshot that may carry fields this schema does not have yet (the stub's `sessions`).
    pub fn from_value(v: serde_json::Value) -> Result<Self, serde_json::Error> {
        let sessions = serde_json::from_value(v["sessions"].clone()).unwrap_or_default();
        let mut m = Self::from_snapshot(serde_json::from_value(v)?);
        m.sessions = sessions;
        Ok(m)
    }

    /// Applies one event. Events at or below `seq` are already in the snapshot and are skipped.
    pub fn apply(&mut self, seq: u64, event: &Event) -> Result<bool, MirrorError> {
        if seq <= self.seq {
            return Ok(false);
        }
        if seq != self.seq + 1 {
            return Err(MirrorError::Gap { expected: self.seq + 1, got: seq });
        }
        self.seq = seq;
        match event {
            Event::ProjectAdded(e) => self.projects.push(e.project.clone()),
            Event::ProjectRemoved(e) => self.projects.retain(|p| p.id != e.id),
            Event::Unknown { kind, params } if kind == "session.updated" => {
                if let Ok(new) = serde_json::from_value::<Session>(params["session"].clone()) {
                    match self.sessions.iter_mut().find(|s| s.id == new.id) {
                        Some(s) => *s = new,
                        None => self.sessions.push(new),
                    }
                }
            }
            Event::Unknown { .. } => self.unknown += 1,
        }
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{ProjectAdded, ProjectRemoved};

    fn project(id: &str) -> Project {
        Project { id: id.into(), name: id.into(), path: format!("/src/{id}"), added_at_ms: 1 }
    }

    #[test]
    fn applies_events_in_order_and_skips_ones_the_snapshot_has() {
        let mut m = Mirror::from_snapshot(EventsSubscribeResult { seq: 4, projects: vec![project("a")] });
        assert_eq!(m.apply(4, &Event::ProjectAdded(ProjectAdded { project: project("a") })), Ok(false));
        assert_eq!(m.apply(5, &Event::ProjectAdded(ProjectAdded { project: project("b") })), Ok(true));
        assert_eq!(m.apply(6, &Event::ProjectRemoved(ProjectRemoved { id: "a".into() })), Ok(true));
        assert_eq!(m.projects.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(), ["b"]);
        assert_eq!(m.apply(8, &Event::Unknown { kind: "x".into(), params: Default::default() }), Err(MirrorError::Gap { expected: 7, got: 8 }));
    }

    #[test]
    fn unknown_events_advance_seq_without_failing() {
        let mut m = Mirror::default();
        assert_eq!(m.apply(1, &Event::Unknown { kind: "session.added".into(), params: Default::default() }), Ok(true));
        assert_eq!((m.seq, m.unknown), (1, 1));
    }
}
