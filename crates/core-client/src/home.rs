//! Where Dispatch keeps its data when no `DISPATCH_*_HOME` says otherwise.
//!
//! The core reads the same rule (`platform::data_root` in dispatch-core), so
//! the app finds the core it would start: change both together. The root is
//! short on purpose: sockets live under it, and a path under
//! `~/Library/Application Support` would pass macOS's 103-byte socket limit.
//! Never `~/.dispatch`, which is the older Dispatch app's.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

/// `$XDG_DATA_HOME/dispatch`, else `~/.local/share/dispatch`, on macOS too.
/// On Windows `%LOCALAPPDATA%\Dispatch`.
pub fn data_root() -> PathBuf {
    if cfg!(windows) {
        return windows_data_root_from(std::env::var_os("LOCALAPPDATA"), std::env::home_dir())
            .unwrap_or_default();
    }
    data_root_from(std::env::var_os("XDG_DATA_HOME"), std::env::home_dir()).unwrap_or_default()
}

/// `data_root` on Windows, from its inputs: `%LOCALAPPDATA%\Dispatch`, else
/// `<home>\AppData\Local\Dispatch`.
pub fn windows_data_root_from(local: Option<OsString>, home: Option<PathBuf>) -> Option<PathBuf> {
    let base = local
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| home.map(|h| h.join("AppData").join("Local")))?;
    Some(base.join("Dispatch"))
}

/// `data_root` from its inputs. The XDG spec says a relative
/// `XDG_DATA_HOME` is ignored, and so is an empty one.
pub fn data_root_from(xdg_data_home: Option<OsString>, home: Option<PathBuf>) -> Option<PathBuf> {
    let base = xdg_data_home
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| home.map(|h| h.join(".local").join("share")))?;
    Some(base.join("dispatch"))
}

/// The core's home: `DISPATCH_CORE_HOME` when set, else `<data root>/core`.
pub fn core_home(set: Option<OsString>, data_root: &Path) -> PathBuf {
    set.map_or_else(|| data_root.join("core"), PathBuf::from)
}

/// The core's default home through 1.0.1, inside the older app's `~/.dispatch`.
pub fn old_core_home(user_home: &Path) -> PathBuf {
    user_home.join(".dispatch").join("core")
}

/// One line when the core's state for `session` is at the old default
/// (`old`) and nothing is at the new home yet, so a core started now would
/// start empty. Nothing is moved.
pub fn core_notice(old: &Path, new: &Path, session: &str) -> Option<String> {
    let had = old.join(session).join("machine.db");
    if new == old || !had.exists() || new.join(session).exists() {
        return None;
    }
    Some(format!(
        "The core now keeps its state in {}; yours is still in {} (not moved). \
         To keep using it, set DISPATCH_CORE_HOME={} or move it.",
        new.display(),
        old.display(),
        old.display()
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_absolute_xdg_data_home_wins_and_a_relative_one_is_ignored() {
        let home = Some(PathBuf::from("/home/ada"));
        assert_eq!(
            data_root_from(Some("/data".into()), home.clone()),
            Some(PathBuf::from("/data/dispatch"))
        );
        for ignored in ["", "rel/data"] {
            assert_eq!(
                data_root_from(Some(ignored.into()), home.clone()),
                Some(PathBuf::from("/home/ada/.local/share/dispatch")),
                "{ignored:?}"
            );
        }
    }

    #[test]
    fn the_env_core_home_wins_over_the_default() {
        let root = Path::new("/data/dispatch");
        assert_eq!(
            core_home(Some("/mine".into()), root),
            PathBuf::from("/mine")
        );
        assert_eq!(core_home(None, root), PathBuf::from("/data/dispatch/core"));
    }

    #[test]
    fn core_state_left_at_the_old_default_is_named_with_both_paths() {
        let tmp = tempfile::tempdir().unwrap();
        let (old, new) = (tmp.path().join("old"), tmp.path().join("new"));
        assert_eq!(core_notice(&old, &new, "default"), None);

        std::fs::create_dir_all(old.join("default")).unwrap();
        std::fs::write(old.join("default/machine.db"), "").unwrap();
        let line = core_notice(&old, &new, "default").expect("a notice");
        assert!(!line.contains('\n'));
        assert!(line.contains(&new.display().to_string()), "{line}");
        assert!(line.contains(&old.display().to_string()), "{line}");
        // Another session's state is not this one's.
        assert_eq!(core_notice(&old, &new, "work"), None);

        std::fs::create_dir_all(new.join("default")).unwrap();
        assert_eq!(core_notice(&old, &new, "default"), None);
    }
}
