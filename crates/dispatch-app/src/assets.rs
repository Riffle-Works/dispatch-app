//! Where `svg("icons/x.svg")` in a mod reads from: the app folder first (the
//! person's own `icons/`), then `shipped/lib/` (the shipped icon set). A path
//! never leaves those folders: `..` is refused and links are resolved before
//! the check.

use std::borrow::Cow;
use std::path::{Component, Path, PathBuf};

use gpui::{AssetSource, SharedString};

/// The app folder's assets.
pub struct Assets {
    roots: Vec<PathBuf>,
}

impl Assets {
    pub fn new(home: &app_core::AppHome) -> Assets {
        Assets {
            roots: vec![home.root.clone(), home.shipped().join("lib")],
        }
    }

    /// The file `path` names under one of the roots, if one holds it.
    fn find(&self, path: &str) -> Option<PathBuf> {
        let rel = Path::new(path);
        if rel
            .components()
            .any(|c| !matches!(c, Component::Normal(_) | Component::CurDir))
        {
            return None;
        }
        self.roots.iter().find_map(|root| {
            let root = root.canonicalize().ok()?;
            let file = root.join(rel).canonicalize().ok()?;
            (file.starts_with(&root) && file.is_file()).then_some(file)
        })
    }
}

impl AssetSource for Assets {
    fn load(&self, path: &str) -> anyhow::Result<Option<Cow<'static, [u8]>>> {
        Ok(self
            .find(path)
            .and_then(|f| std::fs::read(f).ok())
            .map(Cow::Owned))
    }

    fn list(&self, _path: &str) -> anyhow::Result<Vec<SharedString>> {
        Ok(Vec::new())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_persons_icon_wins_and_nothing_leaves_the_folder() {
        let dir = tempfile::tempdir().unwrap();
        let home = app_core::AppHome::new(dir.path());
        std::fs::create_dir_all(home.shipped().join("lib/icons")).unwrap();
        std::fs::create_dir_all(home.root.join("icons")).unwrap();
        std::fs::write(home.shipped().join("lib/icons/a.svg"), "shipped").unwrap();
        std::fs::write(home.shipped().join("lib/icons/b.svg"), "shipped").unwrap();
        std::fs::write(home.root.join("icons/a.svg"), "mine").unwrap();
        let a = Assets::new(&home);
        let read = |p: &str| {
            a.load(p)
                .unwrap()
                .map(|b| String::from_utf8(b.into_owned()).unwrap())
        };
        assert_eq!(read("icons/a.svg").as_deref(), Some("mine"));
        assert_eq!(read("icons/b.svg").as_deref(), Some("shipped"));
        assert_eq!(read("icons/none.svg"), None);
        assert_eq!(read("../icons/a.svg"), None);
        assert_eq!(read("/etc/hosts"), None);
    }
}
