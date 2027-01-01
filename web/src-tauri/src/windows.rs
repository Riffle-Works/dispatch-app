//! Windows: what the shell and the process calls do that macOS's `open`,
//! Launch Services and WebKit do there.

use std::path::Path;
use std::process::{Command, Stdio};

use core_client::local::quiet;
use tauri::{AppHandle, Manager, Webview};
use windows_sys::Win32::Foundation::CloseHandle;
use windows_sys::Win32::System::Threading::{OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject};

/// Set on a relaunched Dispatch: the process it takes over from.
const AFTER_ENV: &str = "DISPATCH_AFTER_PID";
/// The app's id, which the installer gives its shortcut and notifications go by.
const APP_ID: &str = "foo.dispatch.Dispatch";

/// Opens a web link, or one of Windows' own `ms-settings:` pages, as the
/// person's default program for it. The caller checked what it is.
pub fn open(url: &str) -> Result<(), String> {
    Command::new("rundll32.exe")
        .arg("url.dll,FileProtocolHandler")
        .arg(url)
        .spawn()
        .map(drop)
        .map_err(|e| format!("open: {e}"))
}

/// Shows a file, selected, in File Explorer. It never opens the file.
pub fn reveal(path: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt as _;
    let path = path.display().to_string().replace('/', "\\");
    // Explorer reads its own command line: the quotes go around the path
    // alone. A Windows path holds no quote that could end them.
    if path.contains('"') {
        return Err("not a path".into());
    }
    Command::new("explorer.exe")
        .raw_arg(format!("/select,\"{path}\""))
        .spawn()
        .map(drop)
        .map_err(|e| e.to_string())
}

/// Starts `program` to take over from this process, which then quits.
pub fn relaunch(program: &Path) -> Result<(), String> {
    Command::new(program)
        .args(std::env::args_os().skip(1))
        .env(AFTER_ENV, std::process::id().to_string())
        .env_remove("DISPATCH_WELCOME")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(drop)
        .map_err(|e| format!("could not relaunch: {e}"))
}

/// Waits (at most 15 seconds) for the process this one takes over from, so
/// that it is not taken for a second Dispatch and sent back to the first.
pub fn wait_for_last() {
    let Some(pid) = std::env::var(AFTER_ENV).ok().and_then(|p| p.parse::<u32>().ok()) else {
        return;
    };
    // SAFETY: the handle is checked, used and closed here, once. A process
    // that is gone already has none.
    unsafe {
        let process = OpenProcess(PROCESS_SYNCHRONIZE, 0, pid);
        if !process.is_null() {
            WaitForSingleObject(process, 15_000);
            CloseHandle(process);
        }
    }
}

/// Brings the window to the front: Dispatch was opened again.
pub fn front(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        w.unminimize().ok();
        w.show().ok();
        w.set_focus().ok();
    }
}

/// Whether the person turned Dispatch's notifications, or all of them, off.
/// Windows allows them until then, and never asks.
pub fn notifications_off() -> bool {
    let zero = |key: &str, name: &str| {
        quiet(&mut Command::new("reg.exe"))
            .args(["query", key, "/v", name])
            .stdin(Stdio::null())
            .output()
            .is_ok_and(|o| {
                o.status.success()
                    && String::from_utf8_lossy(&o.stdout).split_whitespace().next_back() == Some("0x0")
            })
    };
    let all = r"HKCU\Software\Microsoft\Windows\CurrentVersion\PushNotifications";
    let ours = format!(r"HKCU\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\{APP_ID}");
    zero(all, "ToastEnabled") || zero(&ours, "Enabled")
}

/// The page as it is drawn, as a PNG.
pub fn snapshot(v: &Webview) -> Result<Vec<u8>, String> {
    use webview2_com::CapturePreviewCompletedHandler;
    use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG;
    use windows::Win32::System::Com::{IStream, STREAM_SEEK_SET};
    use windows::Win32::UI::Shell::SHCreateMemStream;

    /// The most one picture may be.
    const MOST: usize = 64 * 1024 * 1024;

    fn bytes(stream: &IStream) -> windows::core::Result<Vec<u8>> {
        let mut out = Vec::new();
        let mut buf = vec![0u8; 64 * 1024];
        // SAFETY: `buf` is as long as it says, and `read` says how much of
        // it was filled.
        unsafe {
            stream.Seek(0, STREAM_SEEK_SET, None)?;
            loop {
                let mut read = 0u32;
                let most = u32::try_from(buf.len()).unwrap_or(0);
                stream.Read(buf.as_mut_ptr().cast(), most, Some(&raw mut read)).ok()?;
                if read == 0 || out.len() > MOST {
                    return Ok(out);
                }
                out.extend_from_slice(&buf[..read as usize]);
            }
        }
    }

    let (tx, rx) = std::sync::mpsc::channel();
    v.with_webview(move |p| {
        let failed = tx.clone();
        // SAFETY: `with_webview` runs this on the window's own thread, where
        // the controller lives; the handler keeps the stream alive.
        let asked = unsafe {
            (|| {
                let stream = SHCreateMemStream(None).ok_or_else(windows::core::Error::from_thread)?;
                let drawn = stream.clone();
                let done = CapturePreviewCompletedHandler::create(Box::new(move |result| {
                    let _ = tx.send(result.and_then(|()| bytes(&drawn)).map_err(|e| e.to_string()));
                    Ok(())
                }));
                p.controller().CoreWebView2()?.CapturePreview(
                    COREWEBVIEW2_CAPTURE_PREVIEW_IMAGE_FORMAT_PNG,
                    &stream,
                    &done,
                )
            })()
        };
        if let Err(e) = asked {
            let _ = failed.send(Err(e.to_string()));
        }
    })
    .map_err(|e| e.to_string())?;
    rx.recv_timeout(std::time::Duration::from_secs(8))
        .map_err(|_| "the page could not be drawn".to_owned())?
}
