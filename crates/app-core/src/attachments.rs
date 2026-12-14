//! Files a person attached to what they said to the Overseer, read back for
//! the transcript's thumbnails. The core saves each one at
//! `<core dir>/…/conversations/<id>/files/<batch>/<name>` and the line names
//! that path; the core has no call that answers bytes, so the app reads them
//! itself, and from those folders only: a path the window hands in is not
//! trusted to be one.

use std::path::{Component, Path};

/// The largest attachment the core takes (`overseer.say` `files`): 10 MB.
pub const MAX_BYTES: u64 = 10 * 1024 * 1024;

/// The bytes of the attachment at `path`, when it is one: a file of at most
/// [`MAX_BYTES`] at `conversations/<id>/files/<batch>/<name>` under
/// `core_dir`, links and `..` resolved first.
pub fn read(core_dir: &Path, path: &Path) -> Result<Vec<u8>, String> {
    let shown = path.display();
    let root = core_dir
        .canonicalize()
        .map_err(|e| format!("{}: {e}", core_dir.display()))?;
    let real = path.canonicalize().map_err(|e| format!("{shown}: {e}"))?;
    let rest = real
        .strip_prefix(&root)
        .map_err(|_| format!("{shown} is not an Overseer attachment"))?;
    if !in_files(rest) {
        return Err(format!("{shown} is not an Overseer attachment"));
    }
    let meta = std::fs::metadata(&real).map_err(|e| format!("{shown}: {e}"))?;
    if !meta.is_file() {
        return Err(format!("{shown} is not a file"));
    }
    if meta.len() > MAX_BYTES {
        return Err(format!("{shown} is over 10 MB"));
    }
    std::fs::read(&real).map_err(|e| format!("{shown}: {e}"))
}

/// Whether a path under the core's folder ends in
/// `conversations/<id>/files/<batch>/<name>`.
fn in_files(rest: &Path) -> bool {
    let parts: Vec<_> = rest.components().collect();
    let n = parts.len();
    n >= 5
        && parts.iter().all(|c| matches!(c, Component::Normal(_)))
        && parts[n - 5].as_os_str() == "conversations"
        && parts[n - 3].as_os_str() == "files"
}

#[cfg(test)]
mod tests {
    use super::*;

    fn saved(core: &Path, rel: &str, bytes: &[u8]) -> std::path::PathBuf {
        let p = core.join(rel);
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, bytes).unwrap();
        p
    }

    #[test]
    fn reads_an_attachment_under_a_conversation() {
        let t = tempfile::tempdir().unwrap();
        let p = saved(
            t.path(),
            "overseer/conversations/o-1/files/17-ab/shot.png",
            b"png",
        );
        assert_eq!(read(t.path(), &p).unwrap(), b"png");
    }

    #[test]
    fn refuses_files_outside_the_attachment_folders() {
        let t = tempfile::tempdir().unwrap();
        let core = t.path().join("core");
        let token = saved(&core, "operator.token", b"secret");
        let near = saved(&core, "overseer/conversations/o-1/log.jsonl", b"{}");
        let outside = saved(t.path(), "elsewhere/conversations/o-1/files/1/x.png", b"x");
        for p in [&token, &near, &outside] {
            assert!(read(&core, p).is_err(), "{} was read", p.display());
        }
        // `..` back out of the folder is resolved before the check.
        let dotted = core.join("overseer/conversations/o-1/files/1/../../../../operator.token");
        assert!(read(&core, &dotted).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn refuses_a_link_out_of_the_folder() {
        let t = tempfile::tempdir().unwrap();
        let core = t.path().join("core");
        let token = saved(&core, "operator.token", b"secret");
        let link = core.join("overseer/conversations/o-1/files/1/x.png");
        std::fs::create_dir_all(link.parent().unwrap()).unwrap();
        std::os::unix::fs::symlink(&token, &link).unwrap();
        assert!(read(&core, &link).is_err());
    }

    #[test]
    fn refuses_one_over_the_limit() {
        let t = tempfile::tempdir().unwrap();
        let p = t.path().join("conversations/o-1/files/1/big.bin");
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        let f = std::fs::File::create(&p).unwrap();
        f.set_len(MAX_BYTES + 1).unwrap();
        assert!(read(t.path(), &p).unwrap_err().contains("over 10 MB"));
    }
}
