//! What the app knows of the core: a mirror of its state (`mirror`), the
//! feed that keeps it in step (`feed`), how a core is found (`find`), and
//! the Overseer's conversation and what waits on the person (`overseer`),
//! and the logs of the runs a mod looks at (`run_logs`).

pub mod feed;
pub mod find;
pub mod mirror;
pub mod overseer;
pub mod run_logs;
pub mod teammates;

pub use feed::{CoreState, FeedHandle, FeedMsg, follow};
pub use mirror::{Change, Mirror, MirrorError};
pub use teammates::Open;
