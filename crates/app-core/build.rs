//! Embeds every file under the repository's `defaults/` folder, so the app
//! carries its shipped layouts, mods, keys, settings and guide inside the binary,
//! and a copy of `lib/ui.js` beside every shipped mod.

use std::fmt::Write as _;
use std::path::{Path, PathBuf};

fn main() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../defaults");
    println!("cargo:rerun-if-changed={}", root.display());
    let mut files = Vec::new();
    walk(&root, &root, &mut files);
    // Mods import only files in their own folder, so the shared helpers in
    // `lib/ui.js` ship as `ui.js` beside every shipped mod's `main.js`.
    let ui = root.join("lib/ui.js");
    if ui.is_file() {
        let ui = ui.canonicalize().expect("canonical path");
        let mods: Vec<String> = files
            .iter()
            .filter_map(|(rel, _)| rel.strip_prefix("mods/")?.strip_suffix("/main.js"))
            .map(str::to_owned)
            .collect();
        for m in mods {
            files.push((format!("mods/{m}/ui.js"), ui.clone()));
        }
    }
    files.sort();
    let mut out = String::from(
        "/// Every shipped file: its path under the app folder and its bytes.\npub static SHIPPED: &[(&str, &[u8])] = &[\n",
    );
    for (rel, abs) in files {
        println!("cargo:rerun-if-changed={}", abs.display());
        writeln!(
            out,
            "    ({rel:?}, include_bytes!({:?})),",
            abs.display().to_string()
        )
        .unwrap();
    }
    out.push_str("];\n");
    let dest = Path::new(&std::env::var("OUT_DIR").expect("OUT_DIR")).join("shipped.rs");
    std::fs::write(dest, out).expect("write shipped.rs");
}

fn walk(root: &Path, dir: &Path, out: &mut Vec<(String, PathBuf)>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for e in entries.flatten() {
        let path = e.path();
        let name = e.file_name();
        if name.to_string_lossy().starts_with('.') {
            continue;
        }
        println!("cargo:rerun-if-changed={}", path.display());
        if path.is_dir() {
            walk(root, &path, out);
        } else {
            let rel = path
                .strip_prefix(root)
                .expect("under root")
                .to_string_lossy()
                .replace('\\', "/");
            out.push((rel, path.canonicalize().expect("canonical path")));
        }
    }
}
