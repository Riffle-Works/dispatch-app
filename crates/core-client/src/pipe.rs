//! Windows: the core's named pipe, offered as a blocking stream like a Unix
//! socket. The client half of dispatch-core's `terminals::platform` (its
//! `windows.rs` and `pipe_owner.rs`): change both together.
//!
//! The pipe's name is derived from the socket's path, which anyone can work
//! out, so another local user could create it first and wait for the token a
//! client sends first. It is therefore opened at identification level (the
//! server cannot act as this user), and used only when this user owns it.

#![allow(unsafe_code)] // Win32 calls on security descriptors and tokens.

use std::future::Future;
use std::io::{self, Read, Write};
use std::os::windows::io::AsRawHandle;
use std::path::Path;
use std::sync::{Arc, OnceLock};
use std::task::{Context, Poll, Wake, Waker};
use std::time::{Duration, Instant};

use tokio::io::Interest;
use tokio::net::windows::named_pipe::{ClientOptions, NamedPipeClient};
use windows_sys::Win32::Foundation::{CloseHandle, HANDLE, LocalFree};
use windows_sys::Win32::Security::Authorization::{GetSecurityInfo, SE_KERNEL_OBJECT};
use windows_sys::Win32::Security::{
    EqualSid, GetTokenInformation, IsValidSid, OWNER_SECURITY_INFORMATION, PSID, TOKEN_QUERY,
    TOKEN_USER, TokenUser,
};
// The CreateFile flag (0x10000), not the impersonation-level enum of the
// same name in `Win32::Security`.
use windows_sys::Win32::Storage::FileSystem::SECURITY_IDENTIFICATION;
use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};

const ERROR_PIPE_BUSY: i32 = 231;
const ERROR_NO_DATA: i32 = 232;
const ERROR_PIPE_NOT_CONNECTED: i32 = 233;
/// How long a connect waits for a busy pipe to free an instance.
const BUSY_WAIT: Duration = Duration::from_secs(2);

/// The pipe that stands for `path`, as the core names it.
fn pipe_name(path: &Path) -> String {
    use sha2::Digest as _;
    let digest = sha2::Sha256::digest(path.to_string_lossy().as_bytes());
    format!(r"\\.\pipe\dispatch-{digest:x}")
}

/// The runtime whose one worker drives every pipe's I/O.
fn runtime() -> &'static tokio::runtime::Runtime {
    static RUNTIME: OnceLock<tokio::runtime::Runtime> = OnceLock::new();
    RUNTIME.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(1)
            .thread_name("core-client-pipes")
            .enable_io()
            .build()
            .expect("start the pipe runtime")
    })
}

struct Unpark(std::thread::Thread);

impl Wake for Unpark {
    fn wake(self: Arc<Self>) {
        self.0.unpark();
    }
}

/// Waits for `future` on this thread, even one inside another runtime: the
/// background runtime's worker does the I/O and wakes it.
fn wait<F: Future>(future: F) -> F::Output {
    let mut future = std::pin::pin!(future);
    let waker = Waker::from(Arc::new(Unpark(std::thread::current())));
    let mut cx = Context::from_waker(&waker);
    loop {
        if let Poll::Ready(value) = future.as_mut().poll(&mut cx) {
            return value;
        }
        std::thread::park();
    }
}

/// One end of the core's pipe. Clones share it, as a socket's do.
#[derive(Debug, Clone)]
pub struct Stream(Arc<NamedPipeClient>);

impl Stream {
    /// Another handle on the same pipe.
    ///
    /// # Errors
    /// Never; it has the shape of a socket's.
    pub fn try_clone(&self) -> io::Result<Stream> {
        Ok(self.clone())
    }
}

/// A pipe that ended reads as an end of file, as a closed socket does.
fn ended(err: &io::Error) -> bool {
    err.kind() == io::ErrorKind::BrokenPipe
        || matches!(
            err.raw_os_error(),
            Some(ERROR_NO_DATA | ERROR_PIPE_NOT_CONNECTED)
        )
}

impl Read for Stream {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        loop {
            match wait(self.0.ready(Interest::READABLE)) {
                Err(err) if ended(&err) => return Ok(0),
                Err(err) => return Err(err),
                Ok(_) => {}
            }
            match self.0.try_read(buf) {
                Err(err) if err.kind() == io::ErrorKind::WouldBlock => {}
                Err(err) if ended(&err) => return Ok(0),
                other => return other,
            }
        }
    }
}

impl Write for Stream {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        loop {
            wait(self.0.ready(Interest::WRITABLE))?;
            match self.0.try_write(buf) {
                Err(err) if err.kind() == io::ErrorKind::WouldBlock => {}
                other => return other,
            }
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// Opens the pipe that stands for `path`, waiting briefly while every
/// instance is busy. `NotFound` when nobody serves it; `PermissionDenied`
/// when another user's process does.
pub fn connect(path: &Path) -> io::Result<Stream> {
    let name = pipe_name(path);
    let _context = runtime().enter();
    let deadline = Instant::now() + BUSY_WAIT;
    loop {
        match open(&name) {
            Ok(client) => return Ok(Stream(Arc::new(client))),
            Err(err)
                if err.raw_os_error() == Some(ERROR_PIPE_BUSY) && Instant::now() < deadline =>
            {
                std::thread::sleep(Duration::from_millis(10));
            }
            Err(err) => return Err(err),
        }
    }
}

/// Opens the pipe `name`, and keeps it only when this user owns it.
fn open(name: &str) -> io::Result<NamedPipeClient> {
    let client = ClientOptions::new()
        .security_qos_flags(SECURITY_IDENTIFICATION)
        .open(name)?;
    // Dropping `client` closes it: nothing was sent.
    let why = match owned_by_me(&client) {
        Ok(true) => return Ok(client),
        Ok(false) => "is owned by another user".to_owned(),
        Err(err) => format!("has no readable owner ({err})"),
    };
    Err(io::Error::new(
        io::ErrorKind::PermissionDenied,
        format!("{name} {why}; nothing was sent to it"),
    ))
}

/// Closes a handle when dropped.
struct Owned(HANDLE);

impl Drop for Owned {
    fn drop(&mut self) {
        // SAFETY: a handle this module opened, closed once.
        unsafe { CloseHandle(self.0) };
    }
}

/// Frees what Windows allocated with `LocalAlloc` when dropped.
struct Local(*mut core::ffi::c_void);

impl Drop for Local {
    fn drop(&mut self) {
        // SAFETY: from a call that allocates with LocalAlloc, freed once.
        unsafe { LocalFree(self.0) };
    }
}

/// Whether the pipe object `client` has open is this user's. Read from the
/// object itself, not from a process id, which could be reused meanwhile.
fn owned_by_me(client: &NamedPipeClient) -> io::Result<bool> {
    let mut owner: PSID = std::ptr::null_mut();
    let mut descriptor = std::ptr::null_mut();
    // SAFETY: the handle is the open pipe `client` owns; `owner` and
    // `descriptor` receive pointers into one buffer freed by `Local` below.
    let status = unsafe {
        GetSecurityInfo(
            client.as_raw_handle().cast(),
            SE_KERNEL_OBJECT,
            OWNER_SECURITY_INFORMATION,
            &raw mut owner,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            &raw mut descriptor,
        )
    };
    if status != 0 {
        return Err(io::Error::from_raw_os_error(
            i32::try_from(status).unwrap_or(i32::MAX),
        ));
    }
    let _descriptor = Local(descriptor);
    let me = this_user()?;
    // SAFETY: `me` starts with a TOKEN_USER whose SID points into `me`, and
    // `owner` points into the descriptor; both are alive until the end.
    unsafe {
        let mine = (*me.as_ptr().cast::<TOKEN_USER>()).User.Sid;
        if owner.is_null() || IsValidSid(owner) == 0 || IsValidSid(mine) == 0 {
            return Err(io::Error::other("not a valid SID"));
        }
        Ok(EqualSid(owner, mine) != 0)
    }
}

/// This process's `TOKEN_USER`, in words that keep it aligned.
fn this_user() -> io::Result<Vec<u64>> {
    let mut token: HANDLE = std::ptr::null_mut();
    // SAFETY: GetCurrentProcess returns a pseudo handle needing no closing;
    // `token` receives a handle closed by `Owned`.
    if unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &raw mut token) } == 0 {
        return Err(io::Error::last_os_error());
    }
    let token = Owned(token);
    let mut len = 0u32;
    // SAFETY: asks only for the size needed; this first call fails by design.
    unsafe { GetTokenInformation(token.0, TokenUser, std::ptr::null_mut(), 0, &raw mut len) };
    let mut buf = vec![0u64; (len as usize).div_ceil(8).max(1)];
    // SAFETY: `buf` holds at least `len` bytes, aligned for TOKEN_USER.
    let ok = unsafe {
        GetTokenInformation(
            token.0,
            TokenUser,
            buf.as_mut_ptr().cast(),
            len,
            &raw mut len,
        )
    };
    if ok == 0 {
        return Err(io::Error::last_os_error());
    }
    Ok(buf)
}

#[cfg(test)]
mod tests {
    use super::{connect, pipe_name};
    use std::path::Path;

    #[test]
    fn a_path_has_one_pipe_and_nobody_serving_it_is_not_found() {
        let (a, b) = (Path::new(r"C:\x\core.sock"), Path::new(r"C:\y\core.sock"));
        assert_eq!(pipe_name(a), pipe_name(a));
        assert_ne!(pipe_name(a), pipe_name(b));
        let none = connect(Path::new(r"C:\no\such\core.sock")).unwrap_err();
        assert_eq!(none.kind(), std::io::ErrorKind::NotFound);
    }
}
