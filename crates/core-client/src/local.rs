//! What differs between systems in reaching a program on this machine: the
//! core's local transport (a Unix socket, or a named pipe on Windows) and
//! starting a program without a window of its own.

use std::process::Command;

#[cfg(unix)]
pub use std::os::unix::net::UnixStream as Stream;

/// Connects to what listens at `path`.
#[cfg(unix)]
pub fn connect(path: &std::path::Path) -> std::io::Result<Stream> {
    Stream::connect(path)
}

#[cfg(windows)]
pub use crate::pipe::{Stream, connect};

/// Keeps `cmd` from opening a console window: on Windows each console
/// program a window starts would otherwise get one.
pub fn quiet(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt as _;
        /// `CREATE_NO_WINDOW`.
        const NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(NO_WINDOW);
    }
    cmd
}
