//! What the app knows of the core: a mirror of its state (`mirror`), the
//! feed that keeps it in step (`feed`), how a core is found (`find`), and
//! the Overseer's conversation and what waits on the person (`overseer`).

pub mod feed;
pub mod find;
pub mod mirror;
pub mod overseer;
pub mod teammates;

pub use feed::{CoreState, FeedHandle, FeedMsg, follow};
pub use mirror::{Change, Mirror, MirrorError};
pub use teammates::Open;
