//! What the app knows of the core: a mirror of its state (`mirror`), the
//! feed that keeps it in step (`feed`), and how a core is found (`find`).

pub mod feed;
pub mod find;
pub mod mirror;
pub mod teammates;

pub use feed::{CoreState, FeedHandle, FeedMsg, follow};
pub use mirror::{Change, Mirror, MirrorError};
pub use teammates::Open;
