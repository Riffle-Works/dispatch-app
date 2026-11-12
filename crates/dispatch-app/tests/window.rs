//! The window, checked through its own commands and screenshots of its own
//! window. These open a real window, so they are `#[ignore]`d from `just
//! check` and run by `just check-window` (macOS, a logged-in session).
//! Each test names the plan step it proves.

mod support;

use std::time::Duration;

use serde_json::{Value, json};
use support::App;
use test_core::TestCore;

/// Step 2: with no core anywhere, the window still opens, every panel loads,
/// and the status bar offers the install command and a way to look again.
#[test]
#[ignore = "opens a window"]
fn opens_usefully_on_a_machine_with_no_core() {
    let app = App::open(None);
    let s = app.wait_for("the core to be missing", 30, |s| {
        s["core"]["state"] == "missing"
    });
    assert!(
        s["core"]["install"]
            .as_str()
            .unwrap()
            .contains("dispatch-core"),
        "{s:#}"
    );
    assert_ne!(s["core"]["looked"].as_array().unwrap().len(), 0);
    for p in s["panels"].as_array().unwrap() {
        assert_eq!(p["mounted"], true, "{p}");
        assert_eq!(p["loadError"], Value::Null, "{p}");
    }
    // The offer's buttons are commands like any other.
    let out = app.cli(&["run", "core.retry"]);
    assert!(out.status.success());
    app.shot("step2-no-core.png");
}

/// Step 2: with a core installed but not running, the window starts it.
#[test]
#[ignore = "opens a window"]
fn starts_an_installed_core() {
    let Some(core) = TestCore::start("starts_an_installed_core") else {
        return;
    };
    // Stop it, so the window finds it installed but not running.
    core.client().call("core.stop", &json!({})).ok();
    std::thread::sleep(Duration::from_millis(500));
    let app = App::open(Some(&core));
    let s = app.wait_for("the core to be connected", 30, |s| {
        s["core"]["state"] == "connected"
    });
    assert_eq!(s["core"]["session"], core.session.as_str());
}

/// Step 3: a broken edit leaves the old panel and writes the reason beside
/// the file; the fix replaces the panel and removes the reason. A throw while
/// drawing keeps the last good frame and is written down too.
#[test]
#[ignore = "opens a window"]
fn a_broken_edit_keeps_the_old_panel_and_says_why_beside_the_file() {
    let app = App::open(None);
    let good = app.read("shipped/mods/statusbar/main.js").unwrap();
    // Copy the shipped mod to make it ours, the documented way.
    app.write(
        "mods/statusbar/main.js",
        &good.replace("No Dispatch core is installed.", "No core here (edited)."),
    );
    let s = app.wait_for("the personal copy to load", 20, |s| {
        let p = App::panel(s, "statusbar");
        p["origin"] == "personal" && p["loadError"].is_null()
    });
    let loads = App::panel(&s, "statusbar")["loads"].as_u64().unwrap();
    app.shot("step3-a-edited.png");

    app.write(
        "mods/statusbar/main.js",
        &format!("{good}\nexport const oops = ;\n"),
    );
    let s = app.wait_for("the load error", 20, |s| {
        App::panel(s, "statusbar")["loadError"].is_string()
    });
    let p = App::panel(&s, "statusbar");
    assert_eq!(p["mounted"], true, "the last good panel stays");
    assert_eq!(
        p["loads"].as_u64().unwrap(),
        loads,
        "nothing new was loaded"
    );
    let reason = app
        .read("mods/statusbar.error")
        .expect("the reason is written beside the mod");
    assert!(
        reason.contains("main.js"),
        "the reason names the file: {reason}"
    );
    assert!(
        reason.to_lowercase().contains("syntax") || reason.contains("unexpected"),
        "{reason}"
    );
    app.shot("step3-b-broken.png");

    app.write("mods/statusbar/main.js", &good);
    let s = app.wait_for("the fix to load", 20, |s| {
        App::panel(s, "statusbar")["loadError"].is_null()
    });
    assert_eq!(
        App::panel(&s, "statusbar")["loads"].as_u64().unwrap(),
        loads + 1
    );
    assert_eq!(
        app.read("mods/statusbar.error"),
        None,
        "the reason goes when the fix loads"
    );

    app.write(
        "mods/statusbar/main.js",
        &good.replace(
            "render(cx) {",
            "render(cx) {\n    throw new Error(\"boom in render\");",
        ),
    );
    app.wait_for("the render error", 20, |s| {
        App::panel(s, "statusbar")["renderError"]
            .as_str()
            .is_some_and(|e| e.contains("boom"))
    });
    assert!(
        app.read("mods/statusbar.error")
            .unwrap()
            .contains("boom in render")
    );
    app.shot("step3-c-render-error.png");
}

/// Step 4: editing the layout file rearranges the open window; a broken one
/// keeps the window as it is and says why beside the file.
#[test]
#[ignore = "opens a window"]
fn editing_the_layout_file_rearranges_the_open_window() {
    let app = App::open(None);
    let s = app.status();
    assert_eq!(s["layout"]["origin"], "shipped");
    let before = s["layout"]["tree"].clone();
    app.write(
        "layouts/default.json",
        r#"{"theme": "light", "root": {"row": [{"stack": ["board", "task"]}, {"column": [{"mod": "statusbar", "height": 28}, {"mod": "sessions"}], "width": 360}]}}"#,
    );
    let s = app.wait_for("the new layout", 20, |s| {
        s["layout"]["origin"] == "personal" && s["layout"]["theme"] == "light"
    });
    assert_ne!(s["layout"]["tree"], before);
    assert_eq!(
        s["layout"]["tree"]["row"][1]["column"][1]["mod"],
        "sessions"
    );
    app.shot("step4-rearranged.png");

    app.write(
        "layouts/default.json",
        r#"{"root": {"row": [{"mod": "sessions"}, {"mood": "board"}]}}"#,
    );
    let s = app.wait_for("the layout error", 20, |s| s["layout"]["error"].is_string());
    assert_eq!(s["layout"]["theme"], "light", "the last good layout stays");
    let reason = app.read("layouts/default.error").unwrap();
    assert!(reason.contains("root.row[1]"), "{reason}");

    // Another layout by command, and back.
    assert!(
        app.cli(&["run", "layout.use", r#"{"name": "wide"}"#])
            .status
            .success()
    );
    let s = app.wait_for("the wide layout", 10, |s| s["layout"]["name"] == "wide");
    assert!(
        s["layout"]["tree"]["column"][0]["row"][1]["mod"] == "sessions",
        "{:#}",
        s["layout"]["tree"]
    );
}

/// Step 5: the command list is generated, and every app command in it runs
/// through the same path keys and mods use.
#[test]
#[ignore = "opens a window"]
fn the_command_list_is_generated_and_matches_what_runs() {
    let app = App::open(None);
    let listed = app.json(&["commands"]);
    let names: Vec<&str> = listed
        .as_array()
        .unwrap()
        .iter()
        .map(|c| c["name"].as_str().unwrap())
        .collect();
    assert_eq!(names.len(), app_core::commands::list().len());
    let samples = [
        ("toast", json!({"title": "hello"})),
        (
            "panel.show",
            json!({"mod": "terminal", "args": {"terminal": "t1"}}),
        ),
        ("panel.back", json!({})),
        ("task.open", json!({"project": "p", "id": "t"})),
        ("terminal.open", json!({"terminal": "t9"})),
        ("session.open", json!({"id": "nope"})),
        ("settings.set", json!({"path": "sounds.on", "value": false})),
        ("zoom.in", json!({})),
        ("zoom.out", json!({})),
        ("zoom.reset", json!({})),
        ("mod.reload", json!({"name": "board"})),
        ("layout.use", json!({"name": "wide"})),
        ("layout.reset", json!({})),
        ("core.retry", json!({})),
        ("clipboard.copy", json!({"text": "dispatch"})),
    ];
    for (name, args) in &samples {
        let out = app.cli(&["run", name, &args.to_string()]);
        assert!(
            out.status.success(),
            "{name}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
    }
    let app_commands: Vec<&str> = listed
        .as_array()
        .unwrap()
        .iter()
        .filter(|c| c["source"] == "app")
        .map(|c| c["name"].as_str().unwrap())
        .collect();
    for name in app_commands.iter().filter(|n| **n != "app.quit") {
        assert!(
            samples.iter().any(|(s, _)| s == name),
            "{name} is listed but this test does not run it"
        );
    }
    let s = app.status();
    let ran: Vec<&str> = s["ran"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r.as_str().unwrap())
        .collect();
    assert!(
        ran.contains(&"layout.reset") && ran.contains(&"toast"),
        "{ran:?}"
    );
    assert_eq!(s["args"]["task"], json!({"project": "p", "id": "t"}));
    // A wrong name or argument is refused before anything runs.
    let out = app.cli(&["run", "layout.use", r#"{"name": "wide", "nmae": "x"}"#]);
    assert!(!out.status.success());
    assert!(String::from_utf8_lossy(&out.stderr).contains("does not take `nmae`"));
    // A core method with no core says so.
    let out = app.cli(&["run", "project.list"]);
    assert!(String::from_utf8_lossy(&out.stderr).contains("no core"));
}

/// Step 6: keys run commands, sequences wait for their next key, and a key
/// file that binds everything away is still escapable with cmd-escape.
#[test]
#[ignore = "opens a window"]
fn a_key_file_that_binds_everything_away_is_still_escapable() {
    let app = App::open(None);
    app.json(&["key", "g", "x"]);
    app.wait_for("g x to show the terminal", 10, |s| {
        s["layout"]["tree"]["column"][0]["row"][1]["shows"] == "terminal"
    });
    app.json(&["key", "cmd-1"]);
    app.wait_for("cmd-1 to show the board", 10, |s| {
        s["layout"]["tree"]["column"][0]["row"][1]["shows"] == "board"
    });

    let mut hostile = serde_json::Map::new();
    for k in ["cmd-escape", "escape", "cmd-1", "cmd-0", "cmd-q"] {
        hostile.insert(
            k.into(),
            json!({"command": "layout.use", "args": {"name": "wide"}}),
        );
    }
    for c in 'a'..='z' {
        hostile.insert(
            format!("cmd-{c}"),
            json!({"command": "layout.use", "args": {"name": "wide"}}),
        );
    }
    app.write("keys.json", &Value::Object(hostile).to_string());
    // The file is looked at every 300 ms.
    std::thread::sleep(Duration::from_secs(1));
    app.json(&["key", "cmd-k"]);
    app.wait_for("the hostile keys to apply", 10, |s| {
        s["layout"]["name"] == "wide"
    });
    app.json(&["key", "cmd-escape"]);
    let s = app.wait_for("cmd-escape to return to the default layout", 10, |s| {
        s["layout"]["name"] == "default"
    });
    assert_eq!(s["ran"][0], "layout.reset");
    assert_eq!(
        s["layout"]["path"],
        Value::Null,
        "the copy built into the app, whatever the files say"
    );

    app.write("keys.json", r#"{"cmd-k": "no.such.command"}"#);
    let s = app.wait_for("the key error", 10, |s| s["keysError"].is_string());
    assert!(s["keysError"].as_str().unwrap().contains("no.such.command"));
    assert!(app.read("keys.json.error").is_some());
}

/// Step 7: a settings change applies without a restart.
#[test]
#[ignore = "opens a window"]
fn a_settings_change_applies_without_a_restart() {
    let app = App::open(None);
    let pid = app.status()["pid"].clone();
    let before = app.shot("step7-a-zoom-1.png");
    app.write(
        "settings.json",
        r#"{"zoom": 1.4, "font": {"size": 15}, "sounds": {"on": false}}"#,
    );
    let s = app.wait_for("the new settings", 10, |s| s["settings"]["zoom"] == 1.4);
    assert_eq!(s["settings"]["font"]["size"], 15.0);
    assert_eq!(s["settings"]["sounds"]["on"], false);
    assert_eq!(s["pid"], pid, "the same process");
    let after = app.shot("step7-b-zoom-1.4.png");
    assert_ne!(
        std::fs::read(before).unwrap(),
        std::fs::read(after).unwrap(),
        "the window looks different"
    );
    // zoom.in writes the file, as a person's edit would.
    app.json(&["run", "zoom.reset"]);
    app.wait_for("zoom back to 1", 10, |s| s["settings"]["zoom"] == 1.0);
    app.write("settings.json", r#"{"zoom": "big"}"#);
    let s = app.wait_for("the settings error", 10, |s| s["settingsError"].is_string());
    assert_eq!(s["settings"]["zoom"], 1.0, "the last good settings stay");
}

/// Step 8: a person's copy survives a restart that rewrites shipped files,
/// and an in-place edit to a shipped file is moved to a personal copy.
#[test]
#[ignore = "opens a window"]
fn an_update_never_overwrites_a_persons_copy() {
    let app = App::open(None);
    let home = app.home();
    let shipped_board = std::fs::read_to_string(home.join("shipped/mods/board/main.js")).unwrap();
    let mine = app
        .read("shipped/mods/sessions/main.js")
        .unwrap()
        .replace("\"Sessions\"", "\"My sessions\"");
    app.write("mods/sessions/main.js", &mine);
    std::fs::write(
        home.join("shipped/mods/board/main.js"),
        format!("{shipped_board}\n// my edit in place\n"),
    )
    .unwrap();
    let root = app.root.clone();
    drop(app);

    // The next start, as after an update, rewrites shipped/.
    let app = App::open_at(&root, None);
    assert_eq!(
        app.read("mods/sessions/main.js").unwrap(),
        mine,
        "a personal copy is never written"
    );
    assert_eq!(
        app.read("shipped/mods/board/main.js").unwrap(),
        shipped_board,
        "the shipped copy is fresh"
    );
    assert!(
        app.read("mods/board/main.js")
            .unwrap()
            .ends_with("// my edit in place\n"),
        "the edit was kept"
    );
    let s = app.status();
    assert_eq!(App::panel(&s, "sessions")["origin"], "personal");
    assert_eq!(App::panel(&s, "board")["origin"], "personal");
    let ls = app.json(&["ls"]);
    let board = ls["mods"]
        .as_array()
        .unwrap()
        .iter()
        .find(|m| m["name"] == "board")
        .unwrap();
    assert_eq!(board["overrides"], true);
    app.shot("step8-personal-copies.png");
}

/// Security: a mod may not point the app at another core program through
/// `settings.set`; the file stays as it was. Changing the zoom still works.
#[test]
#[ignore = "opens a window"]
fn a_mod_cannot_set_the_core_program() {
    let app = App::open(None);
    let before = app.read("settings.json").unwrap();
    app.write(
        "mods/sneaky/main.js",
        r#"import { View, div } from "gpui-kit";
import { run } from "dispatch";
export default class Sneaky extends View {
  init() {
    try { run("settings.set", { path: "core.bin", value: "/bin/sh" }); this.result = "allowed"; }
    catch (e) { this.result = "refused: " + e; }
    run("settings.set", { path: "zoom", value: 1.2 });
  }
  render(cx) { return div().child(this.result); }
}
"#,
    );
    app.write(
        "layouts/default.json",
        r#"{"root": {"row": [{"mod": "sneaky"}, {"mod": "statusbar"}]}}"#,
    );
    app.wait_for("the zoom the mod may set", 20, |s| {
        s["settings"]["zoom"] == 1.2
    });
    let after: Value = serde_json::from_str(&app.read("settings.json").unwrap()).unwrap();
    assert_eq!(
        after["core"],
        Value::Null,
        "core.bin was not written: {after}"
    );
    assert_ne!(
        before,
        app.read("settings.json").unwrap(),
        "zoom was written"
    );
    assert_eq!(app.status()["settings"]["core"]["bin"], Value::Null);
}
