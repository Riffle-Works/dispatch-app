//! What the app knows of the core: a mirror of its state (`mirror`), the
//! feed that keeps it in step (`feed`), how a core is found (`find`), and
//! the Overseer's conversation and what waits on the person (`overseer`),
//! the logs of the runs a mod looks at (`run_logs`), and how a webview's copy
//! of the lists is kept in step (`page`).

pub mod feed;
pub mod find;
pub mod mirror;
pub mod overseer;
pub mod page;
pub mod run_logs;
pub mod teammates;

pub use feed::{CoreState, FeedHandle, FeedMsg, follow, follow_at};
pub use mirror::{Change, Mirror, MirrorError};
pub use page::Page;
pub use teammates::Open;
