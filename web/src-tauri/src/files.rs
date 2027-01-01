//! Files an agent handed its person (`session.shareFile`): looked at with
//! Quick Look, which shows a file and never runs it, or shown in the Finder.
//! Windows has no such look, so there both show it in File Explorer.
//! Nothing here opens one, since `open` would launch an app or a script an
//! agent chose.

use std::path::{Path, PathBuf};
#[cfg(not(windows))]
use std::process::Command;
use std::sync::Arc;

use tauri::State;

use crate::place::Chosen;

/// A file that is there, by its whole path.
fn file(path: &str) -> Result<PathBuf, String> {
    let p = Path::new(path);
    if !p.is_absolute() {
        return Err("not a whole path".into());
    }
    if !p.is_file() {
        return Err(format!("{path} is not there any more"));
    }
    Ok(p.to_owned())
}

/// Shows the file in Quick Look (`reveal`: in the Finder).
#[tauri::command]
pub fn file_show(chosen: State<'_, Arc<Chosen>>, path: String, reveal: bool) -> Result<(), String> {
    if let Some(machine) = chosen.place.machine() {
        return Err(format!("{path} is on {machine}, not on this computer"));
    }
    show(&file(&path)?, reveal)
}

#[cfg(windows)]
fn show(p: &Path, _reveal: bool) -> Result<(), String> {
    crate::windows::reveal(p)
}

#[cfg(not(windows))]
fn show(p: &Path, reveal: bool) -> Result<(), String> {
    let mut c = if reveal {
        let mut c = Command::new("/usr/bin/open");
        c.arg("-R");
        c
    } else {
        let mut c = Command::new("/usr/bin/qlmanage");
        c.arg("-p");
        c
    };
    let mut child = c
        .arg(p)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    // Quick Look's window is up for as long as the person looks.
    std::thread::spawn(move || child.wait());
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::file;

    #[test]
    fn only_a_file_that_is_there_is_shown() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("-p report.md");
        std::fs::write(&path, "hi").unwrap();
        assert_eq!(file(path.to_str().unwrap()).unwrap(), path);
        for bad in ["report.md", "-R", dir.path().to_str().unwrap(), "/nope/x"] {
            assert!(file(bad).is_err(), "{bad}");
        }
    }
}
