//! `dispatch-app shot`: a screenshot of the app's own window, nothing else on
//! the screen. The window is found by the app's process id in the window
//! server's list, then captured with `screencapture -l`.

use std::path::Path;

#[cfg(target_os = "macos")]
/// The window server's id for the first on-screen, normal-level window `pid` owns.
pub fn window_id(pid: u32) -> Option<u32> {
    use core_foundation::base::CFType;
    use core_foundation::number::CFNumber;
    use core_foundation::string::CFString;
    use core_graphics::window::{
        create_description_from_array, create_window_list, kCGNullWindowID,
        kCGWindowListOptionOnScreenOnly,
    };

    let ids = create_window_list(kCGWindowListOptionOnScreenOnly, kCGNullWindowID)?;
    let infos = create_description_from_array(ids)?;
    let number = |d: &core_foundation::dictionary::CFDictionary<CFString, CFType>,
                  key: &'static str|
     -> Option<i64> {
        d.find(CFString::from_static_string(key))?
            .downcast::<CFNumber>()?
            .to_i64()
    };
    for info in infos.iter() {
        let owner = number(&info, "kCGWindowOwnerPID");
        let layer = number(&info, "kCGWindowLayer");
        if owner == Some(i64::from(pid)) && layer == Some(0) {
            return number(&info, "kCGWindowNumber").and_then(|n| u32::try_from(n).ok());
        }
    }
    None
}

#[cfg(not(target_os = "macos"))]
pub fn window_id(_pid: u32) -> Option<u32> {
    None
}

/// Captures the window of `pid` into `out` (a PNG).
pub fn capture(pid: u32, out: &Path) -> Result<(), String> {
    let id =
        window_id(pid).ok_or_else(|| format!("no on-screen window belongs to process {pid}"))?;
    let status = std::process::Command::new("/usr/sbin/screencapture")
        .args(["-x", "-o", &format!("-l{id}")])
        .arg(out)
        .status()
        .map_err(|e| format!("screencapture: {e}"))?;
    if status.success() && out.is_file() {
        Ok(())
    } else {
        Err(format!(
            "screencapture failed ({status}); the terminal may need screen recording permission"
        ))
    }
}
