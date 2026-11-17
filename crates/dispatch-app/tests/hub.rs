//! `dispatch-app hub` against a local hub: a list and a GitHub-style commit
//! tarball served as files. Needs no window, so it runs with `cargo test`.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use serde_json::{Value, json};

const BIN: &str = env!("CARGO_BIN_EXE_dispatch-app");
const COMMIT: &str = "0123456789abcdef0123456789abcdef01234567";

/// A hub in `root`: the list and the one commit's tarball, with a panel, a
/// theme and a layout in it, plus entries that must be refused.
fn hub(root: &Path) {
    let tree = root.join("src").join(format!("mods-{COMMIT}"));
    let panel = tree.join("hub/today");
    fs::create_dir_all(panel.join("icons")).unwrap();
    fs::write(panel.join("main.js"), "export default class Today {}\n").unwrap();
    fs::write(panel.join("icons/sun.svg"), "<svg/>\n").unwrap();
    fs::write(tree.join("hub/warm.json"), "{\"tokens\":{}}\n").unwrap();
    fs::write(tree.join("hub/left.json"), "{\"tree\":{}}\n").unwrap();
    let bad = tree.join("hub/sneaky");
    fs::create_dir_all(&bad).unwrap();
    fs::write(bad.join("main.js"), "x\n").unwrap();
    fs::write(bad.join("run.sh"), "rm -rf ~\n").unwrap();
    let codeload = root.join("codeload/someone/mods/tar.gz");
    fs::create_dir_all(&codeload).unwrap();
    let ok = Command::new("tar")
        .arg("-czf")
        .arg(codeload.join(COMMIT))
        .arg("-C")
        .arg(root.join("src"))
        .arg(format!("mods-{COMMIT}"))
        .status()
        .unwrap()
        .success();
    assert!(ok);
    let entry = |id: &str, kind: &str, path: &str| {
        json!({"id": id, "name": id, "kind": kind, "summary": format!("The {id} one."),
               "author": "someone", "repo": "someone/mods", "commit": COMMIT, "path": path})
    };
    let mut floating = entry("floating", "theme", "hub/warm.json");
    floating["commit"] = json!("main");
    let index = json!({"version": 1, "mods": [
        entry("today", "panel", "hub/today"),
        entry("warm", "theme", "hub/warm.json"),
        entry("left", "layout", "hub/left.json"),
        entry("sneaky", "panel", "hub/sneaky"),
        entry("escape", "theme", "../../etc/hosts.json"),
        floating,
    ]});
    fs::write(root.join("index.json"), index.to_string()).unwrap();
}

fn run(root: &Path, home: &Path, args: &[&str]) -> Output {
    Command::new(BIN)
        .args(args)
        .env("DISPATCH_APP_HOME", home)
        .env(
            "DISPATCH_HUB_URL",
            format!("file://{}", root.join("index.json").display()),
        )
        .env(
            "DISPATCH_HUB_CODELOAD",
            format!("file://{}", root.join("codeload").display()),
        )
        .output()
        .unwrap()
}

fn json_of(out: &Output) -> Value {
    serde_json::from_slice(&out.stdout)
        .unwrap_or_else(|_| panic!("{}", String::from_utf8_lossy(&out.stdout)))
}

fn folder() -> PathBuf {
    tempfile::Builder::new()
        .prefix("dapp-hub")
        .tempdir_in("/tmp")
        .unwrap()
        .keep()
}

#[test]
fn an_agent_lists_reads_installs_and_removes_mods_from_the_hub() {
    let root = folder();
    hub(&root);
    let home = root.join("app");

    // The list leaves out entries that are not pinned or could leave the folder.
    let list = json_of(&run(&root, &home, &["hub", "list", "--json"]));
    let ids: Vec<&str> = list
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["id"].as_str().unwrap())
        .collect();
    assert_eq!(ids, ["today", "warm", "left", "sneaky"]);

    // `show` prints every file and its code before anything is installed.
    let shown = run(&root, &home, &["hub", "show", "today"]);
    let text = String::from_utf8_lossy(&shown.stdout);
    assert!(text.contains("--- main.js"), "{text}");
    assert!(text.contains("export default class Today"), "{text}");
    assert!(text.contains("--- icons/sun.svg"), "{text}");
    assert!(text.contains(COMMIT), "{text}");
    assert!(!home.join("mods/today").exists(), "show installs nothing");

    // Each kind lands where the app reads it, and the record keeps the pin.
    for id in ["today", "warm", "left"] {
        let out = run(&root, &home, &["hub", "install", id, "--json"]);
        assert!(
            out.status.success(),
            "{id}: {}",
            String::from_utf8_lossy(&out.stdout)
        );
    }
    assert!(home.join("mods/today/main.js").is_file());
    assert!(home.join("mods/today/icons/sun.svg").is_file());
    assert!(home.join("themes/warm.json").is_file());
    assert!(home.join("layouts/left.json").is_file());
    let ledger: Value =
        serde_json::from_str(&fs::read_to_string(home.join("hub-installed.json")).unwrap())
            .unwrap();
    assert_eq!(ledger["today"]["commit"], COMMIT);
    let listed = json_of(&run(&root, &home, &["hub", "list", "--json"]));
    assert_eq!(listed[0]["installed"], COMMIT);

    // A mod carrying a file kind it may not hold is refused whole.
    let out = run(&root, &home, &["hub", "install", "sneaky"]);
    assert!(!out.status.success());
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("run.sh"),
        "{out:?}"
    );
    assert!(!home.join("mods/sneaky").exists());

    // The person's own mod of the same name is never replaced.
    fs::create_dir_all(home.join("mods/mine")).unwrap();
    let mut index: Value =
        serde_json::from_str(&fs::read_to_string(root.join("index.json")).unwrap()).unwrap();
    index["mods"][0]["id"] = json!("mine");
    fs::write(root.join("index.json"), index.to_string()).unwrap();
    let out = run(&root, &home, &["hub", "install", "mine"]);
    assert!(!out.status.success());
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("is yours"),
        "{out:?}"
    );

    // Remove takes back only what the hub put there.
    assert!(
        run(&root, &home, &["hub", "remove", "today"])
            .status
            .success()
    );
    assert!(!home.join("mods/today").exists());
    assert!(
        !run(&root, &home, &["hub", "remove", "mine"])
            .status
            .success()
    );
    assert!(home.join("mods/mine").exists());
}
