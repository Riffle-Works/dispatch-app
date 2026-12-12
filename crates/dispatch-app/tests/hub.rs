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
    fs::write(
        panel.join("panel.tsx"),
        "export default function Today() { return null; }\n",
    )
    .unwrap();
    fs::write(panel.join("icons/sun.svg"), "<svg/>\n").unwrap();
    fs::write(tree.join("hub/warm.json"), "{\"tokens\":{}}\n").unwrap();
    fs::write(tree.join("hub/left.json"), "{\"tree\":{}}\n").unwrap();
    let bad = tree.join("hub/sneaky");
    fs::create_dir_all(&bad).unwrap();
    fs::write(bad.join("panel.tsx"), "x\n").unwrap();
    fs::write(bad.join("run.sh"), "rm -rf ~\n").unwrap();
    // A link inside a mod, pointing out of it.
    let linked = tree.join("hub/linked");
    fs::create_dir_all(&linked).unwrap();
    fs::write(linked.join("panel.tsx"), "x\n").unwrap();
    std::os::unix::fs::symlink("/etc/hosts", linked.join("hosts.json")).unwrap();
    // A shipped panel's name.
    let board = tree.join("hub/board");
    fs::create_dir_all(&board).unwrap();
    fs::write(board.join("panel.tsx"), "x\n").unwrap();
    // A panel for the previous window: main.js and no panel.tsx.
    let gpui = tree.join("hub/gpui");
    fs::create_dir_all(&gpui).unwrap();
    fs::write(gpui.join("main.js"), "export default class Old {}\n").unwrap();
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
        entry("linked", "panel", "hub/linked"),
        entry("board", "panel", "hub/board"),
        entry("gpui", "panel", "hub/gpui"),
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
    assert_eq!(
        ids,
        ["today", "warm", "left", "sneaky", "linked", "board", "gpui"]
    );

    // `show` prints every file and its code before anything is installed.
    let shown = run(&root, &home, &["hub", "show", "today"]);
    let text = String::from_utf8_lossy(&shown.stdout);
    assert!(text.contains("--- panel.tsx"), "{text}");
    assert!(text.contains("export default function Today"), "{text}");
    assert!(text.contains("--- icons/sun.svg"), "{text}");
    assert!(text.contains(COMMIT), "{text}");
    assert!(!home.join("panels/today").exists(), "show installs nothing");
    assert!(
        text.contains(&format!("hub install today {COMMIT}")),
        "{text}"
    );

    // Read at one commit, refused when the list now pins another.
    let other = "f".repeat(40);
    let out = run(&root, &home, &["hub", "install", "today", &other]);
    assert!(!out.status.success());
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("changed since you read"),
        "{out:?}"
    );

    // Each kind lands where the app reads it, and the record keeps the pin.
    for id in ["today", "warm", "left"] {
        let out = run(&root, &home, &["hub", "install", id, COMMIT, "--json"]);
        assert!(
            out.status.success(),
            "{id}: {}",
            String::from_utf8_lossy(&out.stdout)
        );
    }
    assert!(home.join("panels/today/panel.tsx").is_file());
    assert!(home.join("panels/today/icons/sun.svg").is_file());
    assert!(home.join("themes/warm.json").is_file());
    assert!(home.join("layouts/left.json").is_file());
    let ledger: Value =
        serde_json::from_str(&fs::read_to_string(home.join("hub-installed.json")).unwrap())
            .unwrap();
    assert_eq!(ledger["today"]["commit"], COMMIT);
    let listed = json_of(&run(&root, &home, &["hub", "list", "--json"]));
    assert_eq!(listed[0]["installed"], COMMIT);

    // Remove takes back only what the hub put there.
    assert!(
        run(&root, &home, &["hub", "remove", "today"])
            .status
            .success()
    );
    assert!(!home.join("panels/today").exists());
}

#[test]
fn the_hub_refuses_what_it_should_never_install() {
    let root = folder();
    hub(&root);
    let home = root.join("app");
    assert!(
        run(&root, &home, &["hub", "install", "warm", COMMIT])
            .status
            .success()
    );
    // A mod carrying a file kind it may not hold is refused whole.
    let out = run(&root, &home, &["hub", "install", "sneaky"]);
    assert!(!out.status.success());
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("run.sh"),
        "{out:?}"
    );
    assert!(!home.join("panels/sneaky").exists());

    // A link inside a mod is refused, never followed.
    let out = run(&root, &home, &["hub", "install", "linked"]);
    assert!(!out.status.success());
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("a link"),
        "{out:?}"
    );
    assert!(!home.join("panels/linked").exists());

    // A shipped panel's name is never taken.
    let out = run(&root, &home, &["hub", "install", "board"]);
    assert!(!out.status.success());
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("Dispatch ships"),
        "{out:?}"
    );
    assert!(!home.join("panels/board").exists());

    // The person's own mod of the same name is never replaced.
    fs::create_dir_all(home.join("panels/mine")).unwrap();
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

    // A panel named like the theme the hub installed never takes its place.
    index["mods"][0]["id"] = json!("warm");
    fs::write(root.join("index.json"), index.to_string()).unwrap();
    let out = run(&root, &home, &["hub", "install", "warm"]);
    assert!(!out.status.success());
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("installed a theme named"),
        "{out:?}"
    );
    assert!(home.join("themes/warm.json").is_file());
    assert!(!home.join("panels/warm").exists());

    // Remove takes back only what the hub put there.
    assert!(
        !run(&root, &home, &["hub", "remove", "mine"])
            .status
            .success()
    );
    assert!(home.join("panels/mine").exists());

    // A panel without panel.tsx is the previous window's, and refused.
    let out = run(&root, &home, &["hub", "install", "gpui"]);
    assert!(!out.status.success());
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("no panel.tsx"),
        "{out:?}"
    );
    assert!(!home.join("panels/gpui").exists());
}

#[test]
fn a_panel_the_hub_installed_for_the_previous_window_is_replaced_and_removed() {
    let root = folder();
    hub(&root);
    let home = root.join("app");
    // What an older Dispatch left: the GPUI mod in mods/, in the record.
    fs::create_dir_all(home.join("mods/today")).unwrap();
    fs::write(home.join("mods/today/main.js"), "old\n").unwrap();
    let index: Value =
        serde_json::from_str(&fs::read_to_string(root.join("index.json")).unwrap()).unwrap();
    let mut old = index["mods"][0].clone();
    old["commit"] = json!("e".repeat(40));
    fs::write(
        home.join("hub-installed.json"),
        json!({"today": old}).to_string(),
    )
    .unwrap();

    // Remove finds it where the old window had it.
    assert!(
        run(&root, &home, &["hub", "remove", "today"])
            .status
            .success()
    );
    assert!(!home.join("mods/today").exists());

    // Installing again puts the panel file where the window loads it and
    // drops the old mod.
    fs::create_dir_all(home.join("mods/today")).unwrap();
    fs::write(home.join("mods/today/main.js"), "old\n").unwrap();
    fs::write(
        home.join("hub-installed.json"),
        json!({"today": old}).to_string(),
    )
    .unwrap();
    let out = run(&root, &home, &["hub", "install", "today", COMMIT]);
    assert!(out.status.success(), "{out:?}");
    assert!(home.join("panels/today/panel.tsx").is_file());
    assert!(!home.join("mods/today").exists());

    // A panel file the person wrote under that name is never replaced.
    assert!(
        run(&root, &home, &["hub", "remove", "today"])
            .status
            .success()
    );
    fs::create_dir_all(home.join("mods/today")).unwrap();
    fs::write(home.join("mods/today/main.js"), "old\n").unwrap();
    fs::write(
        home.join("hub-installed.json"),
        json!({"today": old}).to_string(),
    )
    .unwrap();
    fs::create_dir_all(home.join("panels/today")).unwrap();
    fs::write(home.join("panels/today/panel.tsx"), "mine\n").unwrap();
    let out = run(&root, &home, &["hub", "install", "today", COMMIT]);
    assert!(!out.status.success());
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("is yours"),
        "{out:?}"
    );
    assert!(
        run(&root, &home, &["hub", "remove", "today"])
            .status
            .success()
    );
    assert_eq!(
        fs::read_to_string(home.join("panels/today/panel.tsx")).unwrap(),
        "mine\n"
    );
    assert!(!home.join("mods/today").exists());
}
