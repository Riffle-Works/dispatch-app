//! What the window knows: one mirror per source, kept in step by the feed.

use core_client::{Mirror, Session};

use crate::feed::{Msg, Source};

#[derive(Default)]
pub struct Model {
    pub core: Option<Mirror>,
    pub stub: Option<Mirror>,
    pub core_error: Option<String>,
    pub stub_error: Option<String>,
    pub gaps: u64,
}

impl Model {
    /// Applies one message; returns true when something on screen may change.
    pub fn apply(&mut self, msg: Msg) -> bool {
        match msg {
            Msg::Snapshot(src, m) => *self.slot(src) = Some(m),
            Msg::Event(src, seq, ev) => {
                let Some(m) = self.slot(src).as_mut() else { return false };
                match m.apply(seq, &ev) {
                    Ok(changed) => return changed,
                    Err(_) => self.gaps += 1,
                }
            }
            Msg::Down(Source::Core, e) => self.core_error = Some(e),
            Msg::Down(Source::Stub, e) => self.stub_error = Some(e),
        }
        true
    }

    fn slot(&mut self, src: Source) -> &mut Option<Mirror> {
        match src {
            Source::Core => &mut self.core,
            Source::Stub => &mut self.stub,
        }
    }

    pub fn sessions(&self) -> &[Session] {
        self.stub.as_ref().map(|m| m.sessions.as_slice()).unwrap_or(&[])
    }
}
