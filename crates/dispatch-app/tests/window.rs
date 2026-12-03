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
    let good = app.read("shipped/mods/topbar/main.js").unwrap();
    // Copy the shipped mod to make it ours, the documented way.
    app.write(
        "mods/topbar/main.js",
        &good.replace("No Dispatch core is installed", "No core here (edited)."),
    );
    let s = app.wait_for("the personal copy to load", 20, |s| {
        let p = App::panel(s, "topbar");
        p["origin"] == "personal" && p["loadError"].is_null()
    });
    let loads = App::panel(&s, "topbar")["loads"].as_u64().unwrap();
    app.shot("step3-a-edited.png");

    app.write(
        "mods/topbar/main.js",
        &format!("{good}\nexport const oops = ;\n"),
    );
    let s = app.wait_for("the load error", 20, |s| {
        App::panel(s, "topbar")["loadError"].is_string()
    });
    let p = App::panel(&s, "topbar");
    assert_eq!(p["mounted"], true, "the last good panel stays");
    assert_eq!(
        p["loads"].as_u64().unwrap(),
        loads,
        "nothing new was loaded"
    );
    let reason = app
        .read("mods/topbar.error")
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

    app.write("mods/topbar/main.js", &good);
    let s = app.wait_for("the fix to load", 20, |s| {
        App::panel(s, "topbar")["loadError"].is_null()
    });
    assert_eq!(
        App::panel(&s, "topbar")["loads"].as_u64().unwrap(),
        loads + 1
    );
    assert_eq!(
        app.read("mods/topbar.error"),
        None,
        "the reason goes when the fix loads"
    );

    app.write(
        "mods/topbar/main.js",
        &good.replace(
            "render(cx) {",
            "render(cx) {\n    throw new Error(\"boom in render\");",
        ),
    );
    app.wait_for("the render error", 20, |s| {
        App::panel(s, "topbar")["renderError"]
            .as_str()
            .is_some_and(|e| e.contains("boom"))
    });
    assert!(
        app.read("mods/topbar.error")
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
        ("run.open", json!({"run": "r-nope"})),
        ("settings.set", json!({"path": "sounds.on", "value": false})),
        ("zoom.in", json!({})),
        ("zoom.out", json!({})),
        ("zoom.reset", json!({})),
        ("mod.reload", json!({"name": "board"})),
        ("layout.use", json!({"name": "wide"})),
        ("layout.reset", json!({})),
        ("core.retry", json!({})),
        ("clipboard.copy", json!({"text": "dispatch"})),
        (
            "app.customize",
            json!({"prompt": "Make the dark theme warmer"}),
        ),
        ("app.area", json!({"area": "customize"})),
        ("app.undo", json!({"change": 999})),
        ("app.revert", json!({"kind": "theme", "name": "nope"})),
        ("app.area", json!({})),
        // No core here, so it says so instead of opening the folder chooser.
        ("app.addProject", json!({})),
        ("browser.open", json!({"url": "https://linear.app"})),
        // The hub list here is a missing file, so these only say so.
        ("hub.refresh", json!({})),
        ("hub.preview", json!({"id": "nope"})),
        ("hub.install", json!({"id": "nope"})),
        ("hub.remove", json!({"id": "nope"})),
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
        App::shows(s) == "terminal"
    });
    app.json(&["key", "cmd-1"]);
    app.wait_for("cmd-1 to show the board", 10, |s| App::shows(s) == "board");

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

/// Splits a shell line the way `sh` would for the guide's commands: words,
/// and single-quoted strings kept whole.
fn shell_words(line: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut word = String::new();
    let mut quoted = false;
    let mut any = false;
    for ch in line.chars() {
        match ch {
            '\'' => {
                quoted = !quoted;
                any = true;
            }
            c if c.is_whitespace() && !quoted => {
                if any {
                    words.push(std::mem::take(&mut word));
                    any = false;
                }
            }
            c => {
                word.push(c);
                any = true;
            }
        }
    }
    if any {
        words.push(word);
    }
    words
}

/// Step 9: an agent adds a panel using only the guide the app wrote and the
/// app's own commands. The test is that agent, with no model: it reads
/// AGENTS.md from the app folder, writes each file the "Add a panel" section
/// shows, and runs each `dispatch-app` command it shows, in order.
#[test]
#[ignore = "opens a window"]
fn an_agent_adds_a_panel_using_only_the_guide_and_the_commands() {
    let app = App::open(None);
    let work = app.root.join("agent");
    std::fs::create_dir_all(&work).unwrap();
    let guide = app
        .read("AGENTS.md")
        .expect("the app writes its guide on start");
    let start = guide
        .find("## Add a panel")
        .expect("the guide says how to add a panel");
    let section = &guide[start..];
    let section = &section[..section[3..].find("\n## ").map_or(section.len(), |i| i + 3)];

    let (mut files, mut commands) = (0, 0);
    let mut rest = section;
    while let Some(open) = rest.find("```") {
        let after = &rest[open + 3..];
        let header_end = after.find('\n').unwrap();
        let header = &after[..header_end];
        let body_end = after[header_end..].find("```").unwrap() + header_end;
        let body = &after[header_end + 1..body_end];
        if let Some(file) = header
            .split_whitespace()
            .find_map(|w| w.strip_prefix("file="))
        {
            app.write(file, body);
            files += 1;
        } else if header.trim() == "sh" {
            for line in body.lines().filter(|l| l.starts_with("dispatch-app ")) {
                let words = shell_words(line);
                let args: Vec<&str> = words[1..].iter().map(String::as_str).collect();
                let out = app.cli_in(&work, &args);
                assert!(
                    out.status.success(),
                    "the guide's `{line}` failed:\n{}{}",
                    String::from_utf8_lossy(&out.stdout),
                    String::from_utf8_lossy(&out.stderr)
                );
                commands += 1;
            }
        }
        rest = &after[body_end + 3..];
    }
    assert!(
        files >= 2 && commands >= 4,
        "the guide showed {files} files and {commands} commands"
    );

    let s = app.wait_for("the guide's panel to be shown", 20, |s| {
        s["layout"]["name"] == "blocked"
    });
    let p = App::panel(&s, "blocked");
    assert_eq!(
        (
            p["mounted"].clone(),
            p["visible"].clone(),
            p["origin"].clone()
        ),
        (json!(true), json!(true), json!("personal")),
        "{p}"
    );
    assert_eq!(p["loadError"], Value::Null);
    assert_eq!(p["renderError"], Value::Null);
    assert!(
        work.join("blocked.png").is_file(),
        "the guide's shot was taken"
    );
    std::fs::copy(
        work.join("blocked.png"),
        support::shots_dir().join("step9-agent-panel.png"),
    )
    .unwrap();
}

/// Starts a program in a terminal the core holds, reporting `osc` (an OSC
/// 7501 body such as `state=blocked`) first when given.
fn run_terminal(core: &TestCore, name: &str, osc: Option<&str>) -> String {
    let script = osc.map_or_else(
        || "sleep 600".to_owned(),
        |o| format!("printf '\\033]7501;{o}\\007'; sleep 600"),
    );
    let t = core
        .client()
        .call(
            "terminal.run",
            &json!({"argv": ["sh", "-c", script], "name": name}),
        )
        .unwrap();
    t["id"].as_str().unwrap().to_owned()
}

/// What a mod drew, as text.
fn tree(app: &App, name: &str) -> String {
    app.json(&["tree", name])["tree"]
        .as_str()
        .unwrap()
        .to_owned()
}

/// Step 10: every session with its status, blocked ones first, kept live;
/// a click opens the session's terminal.
#[test]
#[ignore = "opens a window"]
fn the_sessions_list_shows_every_session_blocked_first() {
    let Some(core) = TestCore::start("sessions_list") else {
        return;
    };
    let msg = "TWF5IEkgcHVzaD8="; // "May I push?"
    run_terminal(&core, "builder", Some("state=working:progress=40"));
    let asker = run_terminal(
        &core,
        "asker",
        Some(&format!("state=blocked:kind=question:msg={msg}")),
    );
    run_terminal(&core, "idler", None);
    let app = App::open(Some(&core));
    app.wait_for("three sessions", 30, |s| s["counts"]["sessions"] == 3);
    // The default layout opens on the Overseer; the sessions open in its place.
    app.json(&["run", "panel.show", r#"{"mod": "sessions"}"#]);
    let mut drawn = String::new();
    for _ in 0..50 {
        drawn = tree(&app, "sessions");
        if drawn.contains("May I push?") && drawn.contains("builder") {
            break;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    let at = |s: &str| {
        drawn
            .find(s)
            .unwrap_or_else(|| panic!("`{s}` is not drawn:\n{drawn}"))
    };
    assert!(at("Needs you") < at("May I push?"), "{drawn}");
    assert!(
        at("May I push?") < at("Working"),
        "blocked comes first:\n{drawn}"
    );
    assert!(at("Working") < at("builder"));
    assert!(drawn.contains("waiting on question"));
    assert!(drawn.contains("idler"));
    app.shot("step10-sessions.png");

    // A session that turns blocked moves up while the window is open.
    let shell = core
        .client()
        .call(
            "terminal.run",
            &json!({"argv": ["/bin/sh"], "name": "late"}),
        )
        .unwrap()["id"]
        .clone();
    core.client()
        .call("terminal.send", &json!({"terminal": shell, "text": "printf '\\033]7501;state=blocked:kind=permission\\007'", "enter": true}))
        .unwrap();
    for _ in 0..100 {
        drawn = tree(&app, "sessions");
        if drawn.contains("late") && drawn.find("late") < drawn.find("Working") {
            break;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    assert!(
        drawn.find("late") < drawn.find("Working"),
        "the newly blocked session moved up:\n{drawn}"
    );

    // A click on a row runs session.open; run it as the click would.
    let sessions = core.client().call("session.list", &json!({})).unwrap();
    let asker_session = sessions["sessions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["terminal"] == asker.as_str())
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    app.json(&[
        "run",
        "session.open",
        &json!({"id": asker_session}).to_string(),
    ]);
    let s = app.wait_for("the session's terminal to show", 10, |s| {
        s["args"]["terminal"]["terminal"] == asker.as_str()
    });
    assert_eq!(App::shows(&s), "terminal");
}

/// Step 11: attach to a terminal the core holds, type into it through the
/// window's keys, resize it to the pane, and scroll back.
#[test]
#[ignore = "opens a window"]
fn the_terminal_pane_attaches_types_resizes_and_scrolls_back() {
    let Some(core) = TestCore::start("terminal_pane") else {
        return;
    };
    let t = core
        .client()
        .call("terminal.run", &json!({"argv": ["/bin/sh"], "name": "sh"}))
        .unwrap();
    let id = t["id"].as_str().unwrap().to_owned();
    let app = App::open(Some(&core));
    app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");
    app.json(&["run", "terminal.open", &json!({"terminal": id}).to_string()]);
    let pane = |s: &Value| {
        s["terminals"]
            .as_array()
            .and_then(|ts| ts.iter().find(|t| t["terminal"] == id.as_str()).cloned())
    };
    app.wait_for("the pane to attach and take the keyboard", 20, |s| {
        pane(s).is_some_and(|p| p["attach"].is_string() && p["focused"] == true)
    });

    // Typed through the window's own key dispatch, as a person's keys come.
    for k in "stty size".chars() {
        let key = if k == ' ' {
            "space".to_owned()
        } else {
            k.to_string()
        };
        app.json(&["key", &key]);
    }
    app.json(&["key", "enter"]);
    let s = app.wait_for("the shell to answer", 20, |s| {
        pane(s).is_some_and(|p| {
            let size = format!("{} {}", p["rows"], p["cols"]);
            p["screen"].as_str().is_some_and(|scr| scr.contains(&size))
        })
    });
    let p = pane(&s).unwrap();
    assert!(
        p["cols"].as_u64().unwrap() > 20 && p["rows"].as_u64().unwrap() > 5,
        "the grid fits the pane: {p}"
    );

    core.client()
        .call(
            "terminal.send",
            &json!({"terminal": id, "text": "seq 1 400", "enter": true}),
        )
        .unwrap();
    app.wait_for("the output", 20, |s| {
        pane(s).is_some_and(|p| p["screen"].as_str().is_some_and(|x| x.contains("400")))
    });
    app.json(&["key", "shift-pageup"]);
    let s = app.wait_for("scrolled back", 10, |s| {
        pane(s).is_some_and(|p| p["scrolled"].as_u64().unwrap_or(0) > 0)
    });
    let screen = pane(&s).unwrap()["screen"].as_str().unwrap().to_owned();
    assert!(
        !screen.contains("\n400"),
        "scrolled back past the end:\n{screen}"
    );
    app.shot("step11-terminal-scrolled.png");
    app.json(&["key", "shift-pagedown"]);
    app.wait_for("back at the bottom", 10, |s| {
        pane(s).is_some_and(|p| p["scrolled"] == 0)
    });
    app.shot("step11-terminal.png");

    // The program keeps running when the pane shows another terminal.
    let other = run_terminal(&core, "other", None);
    app.json(&[
        "run",
        "terminal.open",
        &json!({"terminal": other}).to_string(),
    ]);
    app.wait_for("the other terminal", 20, |s| {
        s["terminals"].as_array().is_some_and(|ts| {
            ts.iter()
                .any(|t| t["terminal"] == other.as_str() && t["attach"].is_string())
        })
    });
    let list = core.client().call("terminal.list", &json!({})).unwrap();
    let first = list["terminals"]
        .as_array()
        .unwrap()
        .iter()
        .find(|t| t["id"] == id.as_str())
        .unwrap()
        .clone();
    assert_eq!(
        first["state"], "live",
        "detaching leaves the program running"
    );
}

/// Polls what a mod drew until `ok` holds.
fn wait_tree(app: &App, name: &str, what: &str, ok: impl Fn(&str) -> bool) -> String {
    let mut drawn = String::new();
    for _ in 0..100 {
        drawn = tree(app, name);
        if ok(&drawn) {
            return drawn;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    panic!("{name} never drew {what}:\n{drawn}");
}

/// A project with tasks, for the board and the task page.
fn board_fixture(core: &TestCore) -> (String, Vec<String>) {
    let c = core.client();
    let p = c
        .call(
            "project.add",
            &json!({"path": core.folder("shop"), "name": "shop"}),
        )
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    c.call(
        "project.add",
        &json!({"path": core.folder("other"), "name": "other"}),
    )
    .unwrap();
    let mut ids = Vec::new();
    for (title, priority, labels, status) in [
        (
            "Checkout fails on a saved card",
            "urgent",
            vec!["bug"],
            "ready",
        ),
        ("Add dark mode", "medium", vec!["design"], "draft"),
        ("Retry webhooks", "high", vec!["infra", "bug"], "review"),
    ] {
        let t = c
            .call("task.create", &json!({"project": p, "title": title, "priority": priority, "labels": labels, "status": status, "body": "Seen twice.\n\n- Repro on staging"}))
            .unwrap();
        ids.push(t["task"]["id"].as_str().unwrap().to_owned());
    }
    c.call(
        "task.claim",
        &json!({"project": p, "id": ids[0], "holder": "human:test", "writes": ["src/**"]}),
    )
    .unwrap();
    (p, ids)
}

/// Step 12: the board lists a project's tasks, as a list or as columns, with
/// filters; it follows the core live and keeps its mode between runs.
#[test]
#[ignore = "opens a window"]
fn the_board_lists_filters_and_follows_the_core() {
    let Some(core) = TestCore::start("board") else {
        return;
    };
    let (project, _ids) = board_fixture(&core);
    let app = App::open(Some(&core));
    app.json(&[
        "run",
        "panel.show",
        &json!({"mod": "board", "args": {"project": project, "mode": "list"}}).to_string(),
    ]);
    let drawn = wait_tree(&app, "board", "the tasks", |d| {
        d.contains("Retry webhooks") && d.contains("Add dark mode")
    });
    assert!(
        drawn.contains("claimed"),
        "the claimed task says so:\n{drawn}"
    );
    assert!(drawn.contains("3 of 3"));
    app.shot("step12-board-list.png");

    app.json(&[
        "run",
        "panel.show",
        &json!({"mod": "board", "args": {"label": "bug", "priority": "urgent"}}).to_string(),
    ]);
    let drawn = wait_tree(&app, "board", "the filtered list", |d| d.contains("1 of 3"));
    assert!(
        drawn.contains("Checkout fails")
            && !drawn.contains("Retry webhooks")
            && !drawn.contains("Add dark mode"),
        "{drawn}"
    );

    app.json(&[
        "run",
        "panel.show",
        &json!({"mod": "board", "args": {"label": null, "priority": null, "mode": "board"}})
            .to_string(),
    ]);
    let drawn = wait_tree(&app, "board", "columns", |d| {
        d.contains("column-review") && d.contains("card-")
    });
    assert!(
        drawn.contains("column-draft") && drawn.contains("column-ready"),
        "{drawn}"
    );

    // A change made elsewhere shows up without asking.
    core.client()
        .call(
            "task.create",
            &json!({"project": project, "title": "Made from the CLI", "status": "draft"}),
        )
        .unwrap();
    wait_tree(&app, "board", "the new task", |d| {
        d.contains("Made from the CLI")
    });
    app.shot("step12-board-columns.png");

    // The mode is the board's own state and survives a restart.
    let root = app.root.clone();
    drop(app);
    let app = App::open_at(&root, Some(&core));
    app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");
    app.json(&["run", "panel.show", r#"{"mod": "board"}"#]);
    wait_tree(&app, "board", "columns after a restart", |d| {
        d.contains("column-draft")
    });
}

/// Step 13: the task page shows a task's fields, its comments and findings,
/// the mail about it and its runs; status and comments change from it.
#[test]
#[ignore = "opens a window"]
fn the_task_page_shows_fields_records_thread_and_runs() {
    let Some(core) = TestCore::start("task_page") else {
        return;
    };
    let (project, ids) = board_fixture(&core);
    let c = core.client();
    c.call(
        "task.comment",
        &json!({"project": project, "id": ids[0], "text": "Reproduced with a test card."}),
    )
    .unwrap();
    c.call("task.append", &json!({"project": project, "id": ids[0], "kind": "finding", "entry": "The token expires before the charge."})).unwrap();
    // Mail from an agent session to the person, mentioning the task.
    let user = std::env::var("USER").unwrap_or_default();
    let joined = c
        .call("session.join", &json!({"client": "test-agent"}))
        .unwrap();
    let agent = core_client::Client::connect_socket(&core.paths().socket).unwrap();
    agent
        .call("session.auth", &json!({"token": joined["token"]}))
        .unwrap();
    agent
        .call("message.send", &json!({"to": [format!("human:{user}")], "body": format!("About {}: can you look?", ids[0])}))
        .unwrap();
    let inbox = c.call("message.inbox", &json!({})).unwrap();
    assert_eq!(
        inbox["items"].as_array().map(Vec::len),
        Some(1),
        "the mail arrived: {inbox}"
    );
    let app = App::open(Some(&core));
    app.wait_for("the tasks", 30, |s| s["counts"]["tasks"] == 3);
    app.json(&[
        "run",
        "task.open",
        &json!({"project": project, "id": ids[0]}).to_string(),
    ]);
    let drawn = wait_tree(&app, "task", "the page", |d| {
        d.contains("Checkout fails on a saved card") && !d.contains("Reading the mail")
    });
    for want in [
        "Reproduced with a test card.",
        "The token expires before the charge.",
        "Finding",
        "human:test",
        "No agent has run on this task yet.",
        "Status",
        "urgent",
    ] {
        assert!(drawn.contains(want), "the page lacks `{want}`:\n{drawn}");
    }
    assert!(
        drawn.contains("can you look?"),
        "the mail about the task is on the page:\n{drawn}"
    );
    app.shot("step13-task-page.png");

    // Changing the status from the page is a command like any other; the page follows.
    app.json(&[
        "run",
        "task.set",
        &json!({"project": project, "id": ids[0], "status": "review"}).to_string(),
    ]);
    app.json(&[
        "run",
        "task.comment",
        &json!({"project": project, "id": ids[0], "text": "Second look done."}).to_string(),
    ]);
    wait_tree(&app, "task", "the new comment", |d| {
        d.contains("Second look done.")
    });
    let t = c
        .call("task.get", &json!({"project": project, "id": ids[0]}))
        .unwrap();
    assert_eq!(t["fields"]["status"], "review");
    app.json(&["run", "panel.back"]);
    app.wait_for("back to the Overseer", 10, |s| App::shows(s) == "overseer");
}

/// The core's free stand-in agent, beside the core, or none (and why).
fn fake_agent(core: &TestCore, test: &str) -> Option<std::path::PathBuf> {
    let fake = core.bin.with_file_name("dispatch-fake-agent");
    if fake.is_file() {
        Some(fake)
    } else {
        eprintln!("{test}: skipped, no dispatch-fake-agent beside the core");
        None
    }
}

/// A conversation with the Overseer, played by the fake agent from `script`.
fn open_overseer(core: &TestCore, fake: &std::path::Path, script: &Value) -> String {
    let path = core.folder("scripts").join("overseer.json");
    std::fs::write(&path, script.to_string()).unwrap();
    core.client()
        .call(
            "overseer.open",
            &json!({"agent": "claude", "program": fake, "env": {"DISPATCH_FAKE_SCRIPT": path}}),
        )
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned()
}

/// The Overseer's lines as `role: text`, as the core keeps them.
fn spoken(core: &TestCore) -> Vec<String> {
    core.client()
        .call("overseer.conversation", &json!({}))
        .unwrap()["lines"]
        .as_array()
        .unwrap()
        .iter()
        .map(|l| {
            format!(
                "{}: {}",
                l["role"].as_str().unwrap(),
                l["text"].as_str().unwrap()
            )
        })
        .collect()
}

/// The Overseer first: the shipped window opens on the Overseer, and what a
/// person types in its box (clicked into, typed, Enter) reaches the
/// conversation and draws the reply.
#[test]
#[ignore = "opens a window"]
fn typing_in_the_overseer_box_reaches_the_conversation() {
    let Some(core) = TestCore::start("overseer_box") else {
        return;
    };
    let Some(fake) = fake_agent(&core, "overseer_box") else {
        return;
    };
    open_overseer(
        &core,
        &fake,
        &json!({"when": [{"contains": "add offline mode", "steps": [{"say": "Planning offline mode."}]}],
                "work": [{"say": "Noted."}]}),
    );
    let app = App::open(Some(&core));
    let s = app.status();
    assert_eq!(App::panel(&s, "overseer")["visible"], true, "{s:#}");
    wait_tree(&app, "overseer", "the empty conversation", |t| {
        t.contains("What should we work on?")
    });

    app.json(&["click", "overseer-box"]);
    app.json(&["type", "add offline mode"]);
    app.json(&["key", "enter"]);
    let mut lines = Vec::new();
    for _ in 0..150 {
        lines = spoken(&core);
        if lines
            .iter()
            .any(|l| l == "assistant: Planning offline mode.")
        {
            break;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    assert_eq!(
        lines.first().map(String::as_str),
        Some("user: add offline mode"),
        "{lines:?}"
    );
    assert!(
        lines
            .iter()
            .any(|l| l == "assistant: Planning offline mode."),
        "{lines:?}"
    );
    let drawn = wait_tree(&app, "overseer", "the person's line and the reply", |t| {
        t.contains("add offline mode") && t.contains("Planning offline mode.")
    });
    assert!(!drawn.contains("Not sent"), "{drawn}");
    app.shot("overseer-box.png");
}

/// A git repository with one empty commit on `main`, in the core's folder.
fn git_repo(core: &TestCore) -> std::path::PathBuf {
    let repo = core.folder("repo");
    for args in [
        &["init", "-q", "-b", "main"][..],
        &["commit", "-q", "--allow-empty", "-m", "start"][..],
    ] {
        let out = std::process::Command::new("git")
            .args(["-c", "user.name=T", "-c", "user.email=t@example.invalid"])
            .args(args)
            .current_dir(&repo)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "{}",
            String::from_utf8_lossy(&out.stderr)
        );
    }
    repo
}

/// The Overseer flags the person down: an agent's tool approval shows under
/// Needs you with a count and a toast, and one click on its first answer
/// answers it, which lets the run go on.
#[test]
#[ignore = "opens a window"]
fn a_flagged_item_shows_in_needs_you_and_a_click_answers_it() {
    let Some(core) = TestCore::start("needs_you") else {
        return;
    };
    let Some(fake) = fake_agent(&core, "needs_you") else {
        return;
    };
    open_overseer(
        &core,
        &fake,
        &json!({"work": [{"say": "Something needs you."}]}),
    );
    let repo = git_repo(&core);
    let c = core.client();
    c.call("project.add", &json!({"path": repo, "name": "p"}))
        .unwrap();
    let task = c
        .call(
            "task.create",
            &json!({"project": "p", "title": "Run the tests", "status": "ready"}),
        )
        .unwrap()["task"]["id"]
        .clone();
    let app = App::open(Some(&core));
    wait_tree(&app, "comingin", "nothing waiting", |t| {
        t.contains("Needs you · 0")
    });

    let script = core.folder("scripts").join("run.json");
    std::fs::write(
        &script,
        json!({"work": [{"tool": "Bash", "input": {"command": "true"}, "ask": true}, {"say": "Tests pass."}]})
            .to_string(),
    )
    .unwrap();
    let run = c
        .call(
            "run.start",
            &json!({"project": "p", "task": task, "agent": "claude", "program": fake,
                    "env": {"DISPATCH_FAKE_SCRIPT": script}}),
        )
        .unwrap()["id"]
        .clone();
    let drawn = wait_tree(&app, "comingin", "the gate under Needs you", |t| {
        t.contains("Needs you · 1") && t.contains("approval")
    });
    let items = c.call("overseer.attention", &json!({})).unwrap()["items"].clone();
    let gate = items[0]["item"].as_str().unwrap().to_owned();
    assert_eq!(items[0]["kind"], "gate");
    assert!(drawn.contains(&gate), "{drawn}");
    let s = app.wait_for("the flag's toast", 30, |s| {
        s["toasts"]
            .as_array()
            .unwrap()
            .iter()
            .any(|t| t["title"] == "Needs you")
    });
    let toasts = s["toasts"].to_string();
    assert!(
        toasts.contains("Run the tests: needs your approval to run true"),
        "{s:#}"
    );
    app.shot("overseer-needs-you.png");

    let clicked = app.json(&["click", &format!("answer-{gate}-approve")]);
    assert!(clicked["x"].as_f64().unwrap() > 0.0, "{clicked}");
    let mut answer = Value::Null;
    for _ in 0..100 {
        answer = c.call("gate.get", &json!({"gate": gate})).unwrap()["answer"].clone();
        if !answer.is_null() {
            break;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    assert!(
        answer.to_string().contains("approve"),
        "the click answered it: {answer}"
    );
    wait_tree(&app, "comingin", "the answered item to leave", |t| {
        !t.contains(&format!("item-{gate}"))
    });
    let mut state = Value::Null;
    for _ in 0..150 {
        state = c.call("run.get", &json!({"run": run})).unwrap()["state"].clone();
        if state != "running" && state != "blocked" && state != "starting" {
            break;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    assert_ne!(state, "blocked", "the run went on");
}

/// The run view: a run's log reads as the agent's words, one step line per
/// tool call and its approval with answer buttons; one click on Approve
/// answers the gate, and the answer then shows in the log.
#[test]
#[ignore = "opens a window"]
fn a_runs_log_reads_as_words_steps_and_an_approval_a_click_answers() {
    let Some(core) = TestCore::start("run_view") else {
        return;
    };
    let Some(fake) = fake_agent(&core, "run_view") else {
        return;
    };
    let repo = git_repo(&core);
    let c = core.client();
    c.call("project.add", &json!({"path": repo, "name": "p"}))
        .unwrap();
    let task = c
        .call(
            "task.create",
            &json!({"project": "p", "title": "Cache the forecast", "status": "ready"}),
        )
        .unwrap()["task"]["id"]
        .clone();
    let script = core.folder("scripts").join("run.json");
    std::fs::write(
        &script,
        json!({"work": [
            {"say": "Reading the forecast code."},
            {"write": "forecast.txt", "content": "sunny\n"},
            {"tool": "Bash", "input": {"command": "python3 -m pytest"}, "ask": true},
            {"say": "Tests pass."},
        ]})
        .to_string(),
    )
    .unwrap();
    let run = c
        .call(
            "run.start",
            &json!({"project": "p", "task": task, "agent": "claude", "program": fake,
                    "env": {"DISPATCH_FAKE_SCRIPT": script}}),
        )
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let app = App::open(Some(&core));
    app.json(&["run", "run.open", &json!({"run": run}).to_string()]);
    let drawn = wait_tree(&app, "run", "words, steps and the approval", |t| {
        t.contains("Said: Reading the forecast code.")
            && t.contains("Step: Wrote forecast.txt")
            && t.contains("Step: Ran: python3 -m pytest")
            && t.contains("Tool approval")
    });
    assert!(drawn.contains("Cache the forecast"), "{drawn}");
    let items = c.call("overseer.attention", &json!({})).unwrap()["items"].clone();
    let gate = items
        .as_array()
        .unwrap()
        .iter()
        .find(|it| it["run"] == run.as_str())
        .and_then(|it| it["item"].as_str())
        .expect("the run's gate waits on the person")
        .to_owned();
    app.shot("run-view.png");

    // The box at the foot talks to the run's agent; the line shows as "You".
    app.json(&["click", "run-box"]);
    app.json(&["type", "Also cache the wind."]);
    app.json(&["key", "enter"]);
    let drawn = wait_tree(&app, "run", "the person's line", |t| {
        t.contains("You: Also cache the wind.") || t.contains("Not sent")
    });
    assert!(!drawn.contains("Not sent"), "{drawn}");

    let clicked = app.json(&["click", &format!("run-answer-{gate}-approve")]);
    assert!(clicked["x"].as_f64().unwrap() > 0.0, "{clicked}");
    let mut answer = Value::Null;
    for _ in 0..100 {
        answer = c.call("gate.get", &json!({"gate": gate})).unwrap()["answer"].clone();
        if !answer.is_null() {
            break;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    assert!(
        answer.to_string().contains("approve"),
        "the click answered it: {answer}"
    );
    wait_tree(&app, "run", "the answer in the log", |t| {
        t.contains("You answered approve") && t.contains("Said: Tests pass.")
    });
}

/// The day the planning tests plan for, so dates and the "today" line hold.
const PLAN_TODAY: &str = "2026-11-12";

/// The planning fixture's board: id, title and fields; `ME` is the operator.
const PLAN_BOARD: &str = r#"[
  ["i1", "Grow revenue", {"kind": "initiative", "status": "working"}],
  ["p1", "Checkout rewrite", {"kind": "project", "parent": "i1", "status": "working", "assignee": "human:ada", "startDate": "2026-11-02", "dueDate": "2026-12-18"}],
  ["m1", "Beta checkout", {"kind": "milestone", "parent": "p1", "dueDate": "2026-11-16", "body": "Done means: card payments work end to end"}],
  ["m2", "Saved cards", {"kind": "milestone", "parent": "p1", "dueDate": "2026-12-10"}],
  ["t1", "Take card payments", {"parent": "m1", "estimate": 3, "priority": "high", "status": "working", "assignee": "human:ada"}],
  ["t2", "Persist the cart across devices", {"parent": "m1", "estimate": 5, "priority": "urgent", "blockedBy": ["t1"]}],
  ["t3", "Show tax at checkout", {"parent": "m1", "estimate": 2, "priority": "medium", "blockedBy": ["t2"]}],
  ["t4", "Retry failed charges", {"parent": "m1", "estimate": 1, "status": "landed"}],
  ["t5", "Store card tokens", {"parent": "m2", "estimate": 3, "blockedBy": ["t6"]}],
  ["t6", "Rotate the vault key", {"parent": "m2", "estimate": 2, "blockedBy": ["t5"]}],
  ["p2", "Search relevance", {"kind": "project", "parent": "i1", "status": "working"}],
  ["m3", "Exact SKU matches", {"kind": "milestone", "parent": "p2", "dueDate": "2026-11-05", "body": "Done means: SKU first"}],
  ["t7", "Rank exact SKU above fuzzy", {"parent": "m3", "estimate": 2, "priority": "high", "status": "review", "assignee": "ME"}],
  ["t8", "Cache the search index", {"parent": "m3", "priority": "medium", "assignee": "ME"}],
  ["p3", "Docs site", {"kind": "project", "status": "working", "assignee": "ME"}],
  ["m4", "Launch docs", {"kind": "milestone", "parent": "p3"}],
  ["t9", "Write the install guide", {"parent": "m4", "estimate": 1, "status": "ready", "assignee": "ME"}]
]"#;

/// A planning board: initiative "Grow revenue" over project "Checkout
/// rewrite" (lead `human:ada`, capacity 2, so over-allocated) with milestone
/// "Beta checkout" due in four days (tasks t1 ← t2 ← t3 chained by
/// `blockedBy`) and "Saved cards" (t5 and t6 blocking each other, a cycle);
/// "Search relevance" with no lead and an overdue milestone; and "Docs site",
/// led by the operator, whose milestone has no date. Returns the project's
/// id and the operator's name as tasks name them.
fn planning_fixture(core: &TestCore) -> (String, String) {
    let c = core.client();
    let folder = core.folder("plan");
    std::fs::create_dir_all(folder.join(".dispatch")).unwrap();
    std::fs::write(
        folder.join(".dispatch/config.yml"),
        "planning:\n  capacity: { \"human:ada\": 2 }\n  defaultCapacity: 8\n  estimates: fibonacci\n",
    )
    .unwrap();
    let p = c
        .call("project.add", &json!({"path": folder, "name": "plan"}))
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let me = c
        .call("planning.week", &json!({"project": p, "today": PLAN_TODAY}))
        .unwrap()["person"]
        .as_str()
        .unwrap()
        .to_owned();
    let board = PLAN_BOARD.replace("ME", &me);
    let board: Vec<(String, String, Value)> = serde_json::from_str(&board).unwrap();
    for (id, title, fields) in board {
        c.call(
            "task.create",
            &json!({"project": p, "title": title, "id": id, "fields": fields}),
        )
        .unwrap();
    }
    (p, me)
}

/// Shows a planning mod on the fixture's day and waits until it has drawn `what`.
fn show_planning(app: &App, name: &str, project: &str, what: &[&str]) -> String {
    app.json(&[
        "run",
        "panel.show",
        &json!({"mod": name, "args": {"project": project, "today": PLAN_TODAY}}).to_string(),
    ]);
    wait_tree(app, name, &what.join(", "), |d| {
        what.iter().all(|w| d.contains(w))
    })
}

/// The planning view: My week, Allocation, Projects, the Timeline and the
/// Graph each draw from their `planning.*` method on a seeded board, a task
/// opens from them, and Allocate applies the plan after a confirm. Each
/// view is shot in dark and light (`docs/shots/planning/` keeps them).
#[test]
#[ignore = "opens a window"]
fn the_planning_views_draw_from_the_cores_planning_methods() {
    let Some(core) = TestCore::start("planning") else {
        return;
    };
    let (project, me) = planning_fixture(&core);
    let app = App::open(Some(&core));
    app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");
    for name in ["week", "allocation", "projects", "timeline", "graph"] {
        let out = app.cli(&["check", name]);
        assert!(
            out.status.success(),
            "dispatch-app check {name}: {}{}",
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        );
    }
    app.json(&["run", "layout.use", r#"{"name": "planning"}"#]);
    app.wait_for("the planning layout", 20, |s| {
        s["layout"]["name"] == "planning"
    });

    let mut shots = Vec::new();
    for theme in ["dark", "light"] {
        app.json(&[
            "run",
            "settings.set",
            &json!({"path": "theme", "value": theme}).to_string(),
        ]);
        app.wait_for("the theme", 20, |s| s["layout"]["theme"] == theme);

        shots.extend(check_planning_views(&app, &project, &me, theme));
    }

    // A task opens from the week, in the view's place.
    show_planning(&app, "week", &project, &["week-task-t9"]);
    app.json(&["click", "week-task-t9"]);
    let s = app.wait_for("the task page", 20, |s| s["args"]["task"]["id"] == "t9");
    assert_eq!(App::shows(&s), "task");

    // Allocate asks first, then gives the lead the next milestone's tasks.
    show_planning(&app, "allocation", &project, &["Allocate 2"]);
    app.json(&["click", "allocate"]);
    wait_tree(&app, "allocation", "the confirm", |d| {
        d.contains("Assign 2 tasks")
    });
    app.json(&["click", "allocate-confirm"]);
    let drawn = wait_tree(&app, "allocation", "the run", |d| d.contains("2 assigned"));
    assert!(drawn.contains("manual"), "{drawn}");
    let t2 = core
        .client()
        .call("task.get", &json!({"project": project, "id": "t2"}))
        .unwrap();
    assert_eq!(t2["fields"]["assignee"], "human:ada", "{t2}");

    // The sidebar reaches them: My week, Timeline, Graph, and All projects.
    app.json(&["run", "layout.use", r#"{"name": "default"}"#]);
    app.wait_for("the default layout", 20, |s| {
        s["layout"]["name"] == "default"
    });
    for (link, view) in [
        ("nav-week", "week"),
        ("nav-timeline", "timeline"),
        ("nav-graph", "graph"),
        ("projects-all", "projects"),
    ] {
        app.json(&["click", link]);
        let s = app.wait_for(view, 20, |s| App::shows(s) == view);
        assert_eq!(App::shows(&s), view);
    }

    let dir = support::shots_dir().join("planning");
    std::fs::create_dir_all(&dir).unwrap();
    for s in shots {
        std::fs::copy(&s, dir.join(s.file_name().unwrap())).unwrap();
    }
}

/// Each planning view on the fixture, checked and shot in `theme`.
fn check_planning_views(
    app: &App,
    project: &str,
    me: &str,
    theme: &str,
) -> Vec<std::path::PathBuf> {
    let mut shots = Vec::new();
    // My week: the operator's tasks by milestone, overdue first, and capacity.
    let drawn = show_planning(
        app,
        "week",
        project,
        // "7 days overdue" only once the pinned day has replaced the real one.
        &[
            "My week",
            "Exact SKU matches",
            "Write the install guide",
            "7 days overdue",
        ],
    );
    let you = format!("{} (you)", me.trim_start_matches("human:"));
    assert!(drawn.contains(&you), "the operator is picked:\n{drawn}");
    assert!(drawn.contains("7 days overdue"), "{drawn}");
    assert!(drawn.contains("No target date"), "{drawn}");
    assert!(drawn.contains("of 8 pts"), "capacity:\n{drawn}");
    assert!(
        drawn.find("This week") < drawn.find("Later"),
        "this week comes first:\n{drawn}"
    );
    shots.push(app.shot(&format!("planning-week-{theme}.png")));

    // Allocation: the lead's tasks past capacity, and why projects are blocked.
    let drawn = show_planning(
        app,
        "allocation",
        project,
        &["Allocating 2", "Persist the cart across devices", "Blocked"],
    );
    assert!(drawn.contains("over capacity"), "{drawn}");
    assert!(drawn.contains("Project has no lead"), "{drawn}");
    assert!(
        drawn.contains("Next milestone is missing: target date, done means"),
        "{drawn}"
    );
    assert!(
        drawn.contains("draft") && drawn.contains("ready"),
        "{drawn}"
    );
    shots.push(app.shot(&format!("planning-allocation-{theme}.png")));

    // Projects: standing, leads, rubric gaps and the audit's warnings.
    let drawn = show_planning(
        app,
        "projects",
        project,
        &["Checkout rewrite", "Warnings", "Blocked chain"],
    );
    assert!(
        drawn.contains("at risk") && drawn.contains("overdue"),
        "{drawn}"
    );
    assert!(drawn.contains("no lead"), "{drawn}");
    assert!(drawn.contains("missing done means"), "{drawn}");
    assert!(
        drawn.contains("Over capacity"),
        "ada is past capacity:\n{drawn}"
    );
    assert!(drawn.contains("Cycle"), "{drawn}");
    shots.push(app.shot(&format!("planning-projects-{theme}.png")));

    // Timeline: lanes by initiative, bars by milestone, banners, today.
    let drawn = show_planning(
        app,
        "timeline",
        project,
        &["Grow revenue", "Beta checkout", "Today"],
    );
    assert!(drawn.contains("No initiative"), "{drawn}");
    assert!(
        drawn.contains("No lead") && drawn.contains("No target date"),
        "{drawn}"
    );
    assert!(
        drawn.contains("Search relevance") && drawn.contains("Launch docs"),
        "{drawn}"
    );
    shots.push(app.shot(&format!("planning-timeline-{theme}.png")));

    // Graph: the milestones as cards, the longest chain beside them.
    let drawn = show_planning(
        app,
        "graph",
        project,
        &["graph-node-m1", "graph-node-m2", "Longest open chain"],
    );
    assert!(drawn.contains("Beta checkout"), "{drawn}");
    shots.push(app.shot(&format!("planning-graph-{theme}.png")));
    shots
}

/// The sidebar's rows, top to bottom, as `nav-<id>` marks.
const NAV: [&str; 11] = [
    "nav-overseer",
    "nav-issues",
    "nav-needs",
    "nav-week",
    "nav-timeline",
    "nav-graph",
    "nav-threads",
    "nav-team",
    "nav-landing",
    "nav-docs",
    "nav-runs",
];

/// The last text a sidebar row draws (its badge's count), or None when
/// the row ends on its label.
fn row_badge(tree: &str, row: &str) -> Option<String> {
    let start = tree.find(&format!("Str(\"{row}\")"))?;
    let rest = &tree[start..];
    let end = rest[1..].find(":id[").map_or(rest.len(), |i| i + 1);
    let texts: Vec<&str> = rest[..end]
        .lines()
        .filter_map(|l| l.trim().strip_prefix("text \""))
        .map(|t| t.trim_end_matches('"'))
        .collect();
    (texts.len() > 1).then(|| texts[texts.len() - 1].to_owned())
}

/// A stand-in for the person's coding agent: a shell script that, started
/// by `app.customize` in the app folder, warms the dark theme the way an
/// agent following the guide would (a small `themes/dark.json`), keeps the
/// words it was given, and stays up like an interactive agent.
fn stand_in_agent(folder: &std::path::Path) -> std::path::PathBuf {
    let path = folder.join("agent.sh");
    std::fs::write(
        &path,
        "#!/bin/sh\nprintf '%s\\n' \"$1\" > asked.txt\nprintf '{\"tokens\": {\"base\": \"#241a12\"}}\\n' > themes/dark.json\necho changed the dark theme\nsleep 60\n",
    )
    .unwrap();
    std::process::Command::new("chmod")
        .args(["+x", path.to_str().unwrap()])
        .status()
        .unwrap();
    path
}

/// The default screen is the old window's: the sidebar with its rows in
/// order and the needs-you count on Overseer and Needs you, the header,
/// and the Overseer between Coming in and Going out. Docs, Threads and
/// Settings open from the sidebar in the middle, and the side columns give
/// way to them; Overseer brings them back.
#[test]
#[ignore = "opens a window"]
fn the_default_screen_is_the_sidebar_and_the_overseer() {
    let Some(core) = TestCore::start("default_screen") else {
        return;
    };
    let Some(fake) = fake_agent(&core, "default_screen") else {
        return;
    };
    open_overseer(&core, &fake, &json!({"work": [{"say": "Noted."}]}));
    let repo = git_repo(&core);
    let c = core.client();
    c.call("project.add", &json!({"path": repo, "name": "storefront"}))
        .unwrap();
    let task = c
        .call(
            "task.create",
            &json!({"project": "storefront", "title": "Run the tests", "status": "ready"}),
        )
        .unwrap()["task"]["id"]
        .clone();
    let app = App::open(Some(&core));
    let s = app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");
    assert_eq!(s["layout"]["name"], "default");
    assert_eq!(App::shows(&s), "overseer");
    for name in ["sidebar", "topbar", "comingin", "overseer", "goingout"] {
        let p = App::panel(&s, name);
        assert_eq!(p["visible"], true, "{name}: {p}");
        assert_eq!(p["loadError"], Value::Null, "{name}: {p}");
    }

    // The rows, in order, and the header's crumbs.
    let side = wait_tree(&app, "sidebar", "the rows", |t| t.contains("Runs"));
    let mut at = 0;
    for mark in NAV.iter().chain(["nav-settings"].iter()) {
        let i = side[at..]
            .find(mark)
            .unwrap_or_else(|| panic!("{mark} after {at}:\n{side}"));
        at += i;
    }
    for words in [
        "Dispatch",
        "storefront",
        "Projects",
        "All",
        "Settings",
        "Operator",
    ] {
        assert!(side.contains(words), "{words}:\n{side}");
    }
    wait_tree(&app, "topbar", "the crumbs", |t| {
        t.contains("storefront") && t.contains("Overseer") && t.contains("Str(\"search\")")
    });
    let middle = wait_tree(&app, "overseer", "the empty conversation", |t| {
        t.contains("What should we work on?")
    });
    // The open conversation was opened without a model: it says so.
    for words in [
        "Plans",
        "pick-model",
        "Agent's default",
        "pick-mode",
        "Default",
    ] {
        assert!(middle.contains(words), "{words}:\n{middle}");
    }
    let landing = wait_tree(&app, "goingout", "Landing", |t| {
        t.contains("Merge all ready (0)")
    });
    assert!(landing.contains("Going out"), "{landing}");

    // Something needs you: the count on Overseer and Needs you.
    let script = core.folder("scripts").join("run.json");
    std::fs::write(
        &script,
        json!({"work": [{"tool": "Bash", "input": {"command": "true"}, "ask": true}, {"say": "Done."}]})
            .to_string(),
    )
    .unwrap();
    c.call(
        "run.start",
        &json!({"project": "storefront", "task": task, "agent": "claude", "program": fake,
                "env": {"DISPATCH_FAKE_SCRIPT": script}}),
    )
    .unwrap();
    wait_tree(&app, "comingin", "the gate", |t| {
        t.contains("Needs you · 1") && t.contains("oldest first · this machine only")
    });
    let side = wait_tree(&app, "sidebar", "the badges", |t| {
        row_badge(t, "nav-overseer").as_deref() == Some("1")
    });
    assert_eq!(
        row_badge(&side, "nav-needs").as_deref(),
        Some("1"),
        "{side}"
    );
    assert_eq!(row_badge(&side, "nav-issues"), None, "{side}");
    app.shot("default-screen.png");

    views_take_the_middle(&app);
}

/// Docs, Threads, Settings, Needs you and Landing each take the middle from
/// the sidebar, the side columns giving way; Overseer brings them back.
fn views_take_the_middle(app: &App) {
    for (mark, view, words) in [
        ("nav-docs", "docs", "Pick a doc to read it."),
        ("nav-threads", "threads", "Pick a thread"),
        ("nav-settings", "settings", "Customize this app"),
        ("nav-needs", "comingin", "Needs you · 1"),
        ("nav-landing", "goingout", "Merge all ready"),
    ] {
        app.json(&["click", mark]);
        let s = app.wait_for(view, 20, |s| App::shows(s) == view);
        if view != "comingin" {
            assert_eq!(App::panel(&s, "comingin")["visible"], false, "{view}");
        }
        if view != "goingout" {
            assert_eq!(App::panel(&s, "goingout")["visible"], false, "{view}");
        }
        wait_tree(app, view, words, |t| t.contains(words));
        wait_tree(app, "topbar", "the crumb", |t| {
            t.contains(match view {
                "comingin" => "Needs you",
                "goingout" => "Landing",
                "docs" => "Docs",
                "threads" => "Threads",
                _ => "Settings",
            })
        });
    }
    app.json(&["click", "nav-overseer"]);
    let s = app.wait_for("the Overseer", 20, |s| App::shows(s) == "overseer");
    assert_eq!(App::panel(&s, "comingin")["visible"], true);
    assert_eq!(App::panel(&s, "goingout")["visible"], true);
}

/// Settings switches the theme, and so does the sidebar's toggle.
#[test]
#[ignore = "opens a window"]
fn the_theme_switches_from_settings_and_the_sidebar() {
    let Some(core) = TestCore::start("settings_theme") else {
        return;
    };
    let app = App::open(Some(&core));
    app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");
    app.json(&["click", "nav-settings"]);
    app.wait_for("settings", 20, |s| App::shows(s) == "settings");
    wait_tree(&app, "settings", "the theme row", |t| {
        t.contains("theme-light")
    });
    app.json(&["click", "theme-light"]);
    let s = app.wait_for("the light theme", 20, |s| s["layout"]["theme"] == "light");
    assert_eq!(s["settings"]["theme"], "light", "{:#}", s["settings"]);
    app.shot("settings-light.png");
    app.json(&["click", "theme-dark"]);
    app.wait_for("the dark theme", 20, |s| s["layout"]["theme"] == "dark");
    app.json(&["click", "theme-toggle"]);
    app.wait_for("light again, from the sidebar", 20, |s| {
        s["layout"]["theme"] == "light"
    });
}

/// The sidebar's top row opens the Projects menu, as 0.56's did: each
/// project with its folder, the current one checked, and Add project…,
/// which adds the chosen folder and makes it the current project.
#[test]
#[ignore = "opens a window"]
fn the_project_picker_lists_projects_and_adds_a_folder() {
    let Some(core) = TestCore::start("picker") else {
        return;
    };
    let (shop, _) = board_fixture(&core);
    let atlas = core.folder("atlas");
    let folder = App::folder();
    let extra = [("DISPATCH_APP_PICK_FOLDER", atlas.to_str().unwrap())];
    let app = App::open_with(&folder, Some(&core), &extra);
    app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");

    app.json(&["click", "project-picker"]);
    let menu = wait_tree(&app, "sidebar", "the Projects menu", |t| {
        t.contains("Add project…")
    });
    for words in ["other", "shop", "/shop"] {
        assert!(menu.contains(words), "{words}:\n{menu}");
    }
    app.shot("project-picker.png");

    // Picking a project closes the menu and shows its board.
    app.json(&["click", &format!("pick-{shop}")]);
    let s = app.wait_for("the shop board", 30, |s| {
        s["args"]["board"]["project"] == shop.as_str()
    });
    assert_eq!(App::shows(&s), "board", "{s:#}");
    wait_tree(&app, "sidebar", "the menu to close", |t| {
        !t.contains("Add project…")
    });

    // Add project… adds the chosen folder and makes it current.
    app.json(&["click", "project-picker"]);
    wait_tree(&app, "sidebar", "the menu", |t| t.contains("Add project…"));
    app.json(&["click", "add-project"]);
    let s = app.wait_for("the new project's board", 30, |s| {
        s["ran"].to_string().contains("app.addProject")
            && s["args"]["board"]["project"] != shop.as_str()
    });
    let added = s["args"]["board"]["project"].as_str().unwrap().to_owned();
    let list = core.client().call("project.list", &json!({})).unwrap();
    assert!(list.to_string().contains(&added), "{list}");
    assert!(list.to_string().contains("atlas"), "{list}");
    let head = wait_tree(&app, "sidebar", "atlas as the current project", |t| {
        t.contains("atlas") && !t.contains("Add project…")
    });
    assert!(head.contains("atlas"), "{head}");
}

/// Settings › Linear signs in from the window: the button sends the browser
/// to Linear's approval page and the row waits for the answer, saying which
/// workspace Linear will approve.
#[test]
#[ignore = "opens a window"]
fn settings_signs_in_to_linear_from_the_window() {
    let Some(core) = TestCore::start("linear-ui") else {
        return;
    };
    board_fixture(&core);
    let folder = App::folder();
    let app = App::open_with(&folder, Some(&core), &[]);
    app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");
    app.json(&["run", "panel.show", r#"{"mod":"settings"}"#]);
    let signed_out = wait_tree(&app, "settings", "the sign-in button", |t| {
        t.contains("Sign in to Linear")
    });
    assert!(
        signed_out.contains("Linear approves the workspace open in your browser"),
        "{signed_out}"
    );
    assert!(
        signed_out.contains("Add project…"),
        "the Projects section adds folders: {signed_out}"
    );

    app.json(&["click", "linear-sign-in"]);
    let waiting = wait_tree(&app, "settings", "the wait for Linear", |t| {
        t.contains("Waiting for Linear")
    });
    assert!(waiting.contains("Open again"), "{waiting}");
    let mut opened = None;
    for _ in 0..50 {
        opened = app.read("browser.log");
        if opened.is_some() {
            break;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    let opened = opened.unwrap_or_default();
    assert!(
        opened.starts_with("https://linear.app/oauth/authorize?"),
        "{opened}"
    );
    assert!(s_ran(&app).contains("browser.open"), "{opened}");
    app.shot("settings-linear-waiting.png");
}

/// The commands the window has run, as one string.
fn s_ran(app: &App) -> String {
    app.status()["ran"].to_string()
}

/// The Hub panel lists what dispatch.foo lists, shows a mod's code before
/// anything is installed, and installs it pinned to its commit.
#[test]
#[ignore = "opens a window"]
fn the_hub_shows_a_mods_code_then_installs_it() {
    let commit = "0123456789abcdef0123456789abcdef01234567";
    let folder = App::folder();
    let hub = folder.join("hub");
    let tree = hub.join("src").join(format!("mods-{commit}"));
    std::fs::create_dir_all(tree.join("hub/today")).unwrap();
    std::fs::write(
        tree.join("hub/today/main.js"),
        "// Today: runs that landed today.\n",
    )
    .unwrap();
    let codeload = hub.join("codeload/someone/mods/tar.gz");
    std::fs::create_dir_all(&codeload).unwrap();
    assert!(
        std::process::Command::new("tar")
            .arg("-czf")
            .arg(codeload.join(commit))
            .arg("-C")
            .arg(hub.join("src"))
            .arg(format!("mods-{commit}"))
            .status()
            .unwrap()
            .success()
    );
    let index = json!({"version": 1, "mods": [{"id": "today", "name": "Today", "kind": "panel",
        "summary": "Runs that landed today.", "author": "someone", "repo": "someone/mods",
        "commit": commit, "path": "hub/today"}]});
    std::fs::write(hub.join("index.json"), index.to_string()).unwrap();
    let url = format!("file://{}", hub.join("index.json").display());
    let load = format!("file://{}", hub.join("codeload").display());
    let extra = [
        ("DISPATCH_HUB_URL", url.as_str()),
        ("DISPATCH_HUB_CODELOAD", load.as_str()),
    ];
    let app = App::open_with(&folder, None, &extra);
    app.json(&["run", "panel.show", r#"{"mod":"hub"}"#]);
    let list = wait_tree(&app, "hub", "the hub's list", |t| {
        t.contains("Runs that landed today")
    });
    assert!(list.contains("read its code before you install"), "{list}");
    wait_tree(&app, "topbar", "the Hub named in the top bar", |t| {
        t.contains("text \"Hub\"")
    });

    app.json(&["click", "hub-preview-today"]);
    let preview = wait_tree(&app, "hub", "the code", |t| {
        t.contains("// Today: runs that landed today.")
    });
    assert!(preview.contains("Install Today"), "{preview}");
    assert!(
        preview.contains("installs to mods/today in your app folder"),
        "{preview}"
    );
    assert!(
        preview.contains(commit) || preview.contains(&commit[..7]),
        "{preview}"
    );
    assert!(
        !app.home().join("mods/today").exists(),
        "a preview installs nothing"
    );
    app.shot("hub-preview.png");

    app.json(&["click", "hub-install"]);
    wait_tree(&app, "hub", "the install", |t| {
        t.contains("Installed Today") && t.contains("installed")
    });
    assert!(app.home().join("mods/today/main.js").is_file());
    let ledger = app.read("hub-installed.json").unwrap_or_default();
    assert!(ledger.contains(commit), "{ledger}");
    app.shot("hub-installed.png");
}

/// The first start welcomes the person in the Overseer's column: what the
/// Overseer is, where the app's files are, and examples that fill the box
/// for the coding agent. Sending one starts that agent in a terminal in
/// the app folder, and what it saves there changes the window. Dismissed,
/// it stays dismissed across a restart; Settings shows it again.
#[test]
#[ignore = "opens a window"]
fn the_first_start_welcomes_and_customize_reaches_the_coding_agent() {
    let Some(core) = TestCore::start("welcome") else {
        return;
    };
    let folder = App::folder();
    let agent = stand_in_agent(&folder);
    // Customize's three columns and the welcome card want room.
    let extra = [
        ("DISPATCH_APP_AGENT_BIN", agent.to_str().unwrap()),
        ("DISPATCH_APP_SIZE", "1440x900"),
    ];
    let app = App::open_with(&folder, Some(&core), &extra);
    app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");
    let home = app.home().display().to_string();
    let drawn = wait_tree(&app, "overseer", "the welcome", |t| {
        t.contains("Welcome to Dispatch")
    });
    assert!(drawn.contains("This is your Overseer"), "{drawn}");
    assert!(drawn.contains(&home), "the real folder, {home}:\n{drawn}");
    assert!(drawn.contains("Open Customize"), "{drawn}");
    app.shot("welcome.png");

    // The welcome leads into Customize, a layout of its own; the work
    // layout setting is left as it was.
    app.json(&["click", "welcome-customize"]);
    let s = app.wait_for("Customize", 20, |s| s["layout"]["name"] == "customize");
    assert!(
        s["settings"]["layout"] == "default" || s["settings"]["layout"].is_null(),
        "{s:#}"
    );
    let drawn = wait_tree(&app, "customize", "the examples", |t| {
        t.contains("Make the dark theme warmer")
    });
    assert!(drawn.contains("Move Going out to the left"), "{drawn}");

    // An example fills the box; Ask Claude starts the agent, drawn here.
    app.json(&["click", "customize-example-5"]);
    app.json(&["click", "customize-send"]);
    let s = app.wait_for("the agent's terminal in Customize", 30, |s| {
        s["args"]["customize"]["terminal"].is_string()
    });
    assert!(s["ran"].to_string().contains("app.customize"), "{s:#}");
    assert_eq!(s["layout"]["name"], "customize", "{s:#}");
    let mut asked = None;
    for _ in 0..100 {
        asked = app.read("asked.txt");
        if asked.is_some() {
            break;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    assert_eq!(asked.as_deref(), Some("Make the dark theme warmer\n"));
    let terminal = core.client().call("terminal.list", &json!({})).unwrap();
    let folder_name = folder.file_name().unwrap().to_str().unwrap();
    assert!(
        terminal.to_string().contains(folder_name),
        "it ran in the app folder: {terminal}"
    );
    // What it saved changed the window, and Live says so, with undo.
    wait_tree(&app, "customize-nav", "the warmer theme", |t| {
        t.contains("#241a12")
    });
    assert!(app.status()["themeError"].is_null());
    wait_tree(&app, "customize-live", "the change", |t| {
        t.contains("The dark theme") && t.contains("Loaded") && t.contains("Undo")
    });
    app.shot("customize-after-edit.png");

    // Undo puts the shipped colours back.
    let first = wait_tree(&app, "customize-live", "an undo", |t| {
        t.contains("live-undo-")
    });
    let mark = first
        .split('"')
        .find(|w| w.starts_with("live-undo-"))
        .unwrap()
        .to_owned();
    app.json(&["click", &mark]);
    wait_tree(&app, "customize-nav", "the shipped base again", |t| {
        !t.contains("#241a12")
    });

    // Back to work: the default layout, as it was.
    app.json(&["click", "area-back"]);
    app.wait_for("work", 20, |s| s["layout"]["name"] == "default");
    app.json(&["click", "nav-overseer"]);
    app.wait_for("the Overseer", 20, |s| App::shows(s) == "overseer");
    // A click is hit-tested against the last painted frame: let work's paint.
    std::thread::sleep(Duration::from_millis(600));
    app.shot("customize-back-to-work.png");

    // Dismissed, it stays dismissed after a restart.
    app.json(&["click", "welcome-dismiss"]);
    wait_tree(&app, "overseer", "the welcome to go", |t| {
        !t.contains("Welcome to Dispatch")
    });
    drop(app);
    let app = App::open_with(&folder, Some(&core), &extra);
    app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");
    let drawn = wait_tree(&app, "overseer", "the conversation", |t| {
        t.contains("What should we work on?")
    });
    assert!(!drawn.contains("Welcome to Dispatch"), "{drawn}");

    // Settings › Customize this app shows it again.
    app.json(&["click", "nav-settings"]);
    wait_tree(&app, "settings", "Customize this app", |t| {
        t.contains("customize-again")
    });
    app.json(&["click", "customize-again"]);
    app.wait_for("the Overseer", 20, |s| App::shows(s) == "overseer");
    wait_tree(&app, "overseer", "the welcome again", |t| {
        t.contains("Welcome to Dispatch")
    });
}

/// Two runs on a `storefront` project whose agents ask their person a
/// question with choices, as the 0.56 screenshots show.
fn questions_fixture(core: &TestCore, fake: &std::path::Path) {
    let repo = git_repo(core);
    let c = core.client();
    c.call("project.add", &json!({"path": repo, "name": "storefront"}))
        .unwrap();
    let me = c
        .call("planning.week", &json!({"project": "storefront"}))
        .unwrap()["person"]
        .as_str()
        .unwrap()
        .to_owned();
    let asks = [
        (
            "Add address autocomplete",
            "Which geocoding provider should this use — no default is specified in the task?",
            ["Google Places", "Mapbox"],
        ),
        (
            "Validate discount codes server-side",
            "Should the API key live in an env var already used elsewhere, or a new one?",
            ["Reuse an existing key", "Add a new one"],
        ),
    ];
    for (i, (title, question, choices)) in asks.iter().enumerate() {
        let task = c
            .call(
                "task.create",
                &json!({"project": "storefront", "title": title, "status": "ready"}),
            )
            .unwrap()["task"]["id"]
            .clone();
        let script = core.folder("scripts").join(format!("ask{i}.json"));
        std::fs::write(
            &script,
            json!({"work": [{"say": "I need to know something first."},
                {"mcp": "msg_send", "arguments": {"to": [me], "body": question, "kind": "question",
                 "blocking": true, "choices": choices}}]})
            .to_string(),
        )
        .unwrap();
        c.call(
            "run.start",
            &json!({"project": "storefront", "task": task, "agent": "claude", "program": fake,
                    "mode": "bypassPermissions", "env": {"DISPATCH_FAKE_SCRIPT": script}}),
        )
        .unwrap();
    }
}

/// The default screen at the old window's size, in both themes, on a fresh
/// app folder (the welcome showing) and once it is dismissed, for
/// `docs/shots/default/`.
#[test]
#[ignore = "opens a window"]
fn the_default_screen_shots() {
    let Some(core) = TestCore::start("default_shots") else {
        return;
    };
    let Some(fake) = fake_agent(&core, "default_shots") else {
        return;
    };
    questions_fixture(&core, &fake);
    let extra = [
        ("DISPATCH_APP_SIZE", "1440x900"),
        ("DISPATCH_APP_PERSON", "Dispatch Demo"),
    ];
    let app = App::open_with(&App::folder(), Some(&core), &extra);
    app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");
    wait_tree(&app, "comingin", "both questions and their choices", |t| {
        t.contains("Needs you · 2") && t.contains("Mapbox") && t.contains("Add a new one")
    });
    let dir = support::shots_dir().join("default");
    std::fs::create_dir_all(&dir).unwrap();
    for welcome in [true, false] {
        if !welcome {
            app.json(&["click", "welcome-dismiss"]);
            wait_tree(&app, "overseer", "the welcome to go", |t| {
                !t.contains("Welcome to Dispatch")
            });
        }
        for theme in ["dark", "light"] {
            app.json(&[
                "run",
                "settings.set",
                &json!({"path": "theme", "value": theme}).to_string(),
            ]);
            app.wait_for("the theme", 20, |s| s["layout"]["theme"] == theme);
            let name = format!(
                "{}-{theme}.png",
                if welcome { "first-run" } else { "overseer" }
            );
            let shot = app.shot(&name);
            std::fs::copy(&shot, dir.join(&name)).unwrap();
        }
    }
}

/// The Graph fixture: an initiative over two projects, a project in none,
/// four milestones, and tasks whose waits cross milestones (Beta checkout's
/// t1 and t3 hold up Saved cards twice; Saved cards' t5 holds up Exact SKU
/// matches once), with landed, working, review, ready and draft work.
const GRAPH_BOARD: &str = r#"[
  ["i1", "Grow revenue", {"kind": "initiative", "status": "working"}],
  ["p1", "Checkout rewrite", {"kind": "project", "parent": "i1", "status": "working"}],
  ["p2", "Search relevance", {"kind": "project", "parent": "i1", "status": "working"}],
  ["p3", "Docs site", {"kind": "project", "status": "working"}],
  ["m1", "Beta checkout", {"kind": "milestone", "parent": "p1"}],
  ["m2", "Saved cards", {"kind": "milestone", "parent": "p1"}],
  ["m3", "Exact SKU matches", {"kind": "milestone", "parent": "p2"}],
  ["m4", "Launch docs", {"kind": "milestone", "parent": "p3"}],
  ["t1", "Take card payments", {"parent": "m1", "status": "working"}],
  ["t2", "Persist the cart across devices", {"parent": "m1", "blockedBy": ["t1"]}],
  ["t3", "Show tax at checkout", {"parent": "m1", "blockedBy": ["t2"]}],
  ["t4", "Retry failed charges", {"parent": "m1", "status": "landed"}],
  ["t5", "Store card tokens", {"parent": "m2", "blockedBy": ["t1"]}],
  ["t6", "Validate discount codes", {"parent": "m2", "blockedBy": ["t3"]}],
  ["t7", "Rank exact SKU above fuzzy", {"parent": "m3", "status": "review"}],
  ["t8", "Cache the search index", {"parent": "m3", "blockedBy": ["t7"]}],
  ["t9", "Rate limit the search endpoint", {"parent": "m3", "blockedBy": ["t5"]}],
  ["t10", "Write the install guide", {"parent": "m4", "status": "ready"}],
  ["t11", "Add a health endpoint", {"parent": "m4", "status": "landed"}],
  ["t12", "Add address autocomplete", {"parent": "m1", "status": "draft"}]
]"#;

/// Clicks a mark in the graph and waits until the graph draws what it should.
fn graph_click(app: &App, mark: &str, what: &str, ok: impl Fn(&str) -> bool) -> String {
    app.json(&["click", mark]);
    wait_tree(app, "graph", what, ok)
}

/// Shows the Graph on the whole board at `level`. `ask` tells one request
/// from the last: the mod applies arguments only when they change.
fn show_graph(app: &App, project: &str, level: &str, ask: &str) {
    app.json(&[
        "run",
        "panel.show",
        &json!({"mod": "graph", "args": {"project": project, "scope": {"kind": "workspace", "id": null}, "level": level, "ask": ask}})
            .to_string(),
    ]);
}

/// A core holding the Graph fixture, and the project's id.
fn graph_fixture(core: &TestCore) -> String {
    let c = core.client();
    let p = c
        .call(
            "project.add",
            &json!({"path": core.folder("storefront"), "name": "storefront"}),
        )
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let board: Vec<(String, String, Value)> = serde_json::from_str(GRAPH_BOARD).unwrap();
    for (id, title, fields) in board {
        c.call(
            "task.create",
            &json!({"project": p, "title": title, "id": id, "fields": fields}),
        )
        .unwrap();
    }
    p
}

/// Each level of the Graph on the fixture, checked and shot in `theme`.
fn check_graph_levels(app: &App, project: &str, theme: &str) -> Vec<std::path::PathBuf> {
    let mut shots = Vec::new();
    // Milestones: a card each, the waits between them counted.
    show_graph(app, project, "milestone", theme);
    let drawn = wait_tree(app, "graph", "the milestone cards", |d| {
        d.contains("graph-node-m1") && d.contains("graph-node-m4")
    });
    for want in [
        "4 milestones",
        "3 waits between them",
        "graph-link-m1-m2",
        "graph-link-m2-m3",
        "Longest open chain",
        "Waits on",
        "Unblocks",
        "Task waits",
    ] {
        assert!(drawn.contains(want), "{want}:\n{drawn}");
    }
    shots.push(app.shot(&format!("graph-milestones-{theme}.png")));

    // Projects and Initiatives: the same cards a level up.
    let drawn = graph_click(app, "graph-level-project", "the project cards", |d| {
        d.contains("graph-node-p1") && d.contains("graph-node-p3")
    });
    assert!(drawn.contains("graph-link-p1-p2"), "{drawn}");
    shots.push(app.shot(&format!("graph-projects-{theme}.png")));
    let drawn = graph_click(app, "graph-level-initiative", "the initiative cards", |d| {
        d.contains("graph-node-i1")
    });
    assert!(drawn.contains("No initiative"), "{drawn}");
    shots.push(app.shot(&format!("graph-initiatives-{theme}.png")));

    // Issues: every linked task, traced by its waits.
    let drawn = graph_click(app, "graph-level-issue", "the tasks", |d| {
        d.contains("graph-node-t2") && d.contains("graph-node-t9")
    });
    assert!(
        !drawn.contains("graph-node-t10"),
        "unlinked work is left off:\n{drawn}"
    );
    assert!(drawn.contains("Not on the chart"), "{drawn}");
    shots.push(app.shot(&format!("graph-issues-{theme}.png")));
    shots
}

/// The Graph, as the old desktop's dependency chart: the Initiatives,
/// Projects, Milestones and Issues levels, counted waits between cards, a
/// card's way down a level, a highlight chip, Find, the side panel and the
/// zoom buttons. Each level is shot in dark and light
/// (`docs/shots/graph/` keeps them).
#[test]
#[ignore = "opens a window"]
fn the_graph_draws_each_level_and_drills_down_like_the_old_chart() {
    let Some(core) = TestCore::start("graph") else {
        return;
    };
    let p = graph_fixture(&core);
    let app = App::open(Some(&core));
    app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");
    let out = app.cli(&["check", "graph"]);
    assert!(
        out.status.success(),
        "dispatch-app check graph: {}{}",
        String::from_utf8_lossy(&out.stdout),
        String::from_utf8_lossy(&out.stderr)
    );
    app.json(&["run", "layout.use", r#"{"name": "planning"}"#]);
    app.wait_for("the planning layout", 20, |s| {
        s["layout"]["name"] == "planning"
    });
    let mut shots = Vec::new();
    for theme in ["dark", "light"] {
        app.json(&[
            "run",
            "settings.set",
            &json!({"path": "theme", "value": theme}).to_string(),
        ]);
        app.wait_for("the theme", 20, |s| s["layout"]["theme"] == theme);
        shots.extend(check_graph_levels(&app, &p, theme));
    }
    shots.push(drive_the_graph(&app, &p));
    let dir = support::shots_dir().join("graph");
    std::fs::create_dir_all(&dir).unwrap();
    for s in shots {
        std::fs::copy(&s, dir.join(s.file_name().unwrap())).unwrap();
    }
}

/// A card's way down and back up, a highlight chip, Find, the zoom buttons
/// and the side panel's toggle, as a person clicks them. Answers the shot of
/// a selected card.
fn drive_the_graph(app: &App, project: &str) -> std::path::PathBuf {
    // A card selected lights its neighbours and offers its way down.
    show_graph(app, project, "milestone", "drive");
    wait_tree(app, "graph", "the cards", |d| d.contains("graph-node-m2"));
    let drawn = graph_click(app, "graph-node-m2", "the milestone's panel", |d| {
        d.contains("graph-drill")
    });
    assert!(
        drawn.contains("Show its tasks") && drawn.contains("Open milestone"),
        "{drawn}"
    );
    let shot = app.shot("graph-select-light.png");
    let drawn = graph_click(app, "graph-drill", "Saved cards' tasks", |d| {
        d.contains("graph-trail-m2") && d.contains("graph-node-t5")
    });
    assert!(
        drawn.contains("Whole board"),
        "the trail climbs back:\n{drawn}"
    );
    graph_click(app, "graph-trail-board", "the whole board", |d| {
        d.contains("graph-node-m1") && !d.contains("graph-trail-m2")
    });

    // A chip highlights its set; Find selects and centres a task.
    let drawn = graph_click(app, "graph-preset-chain", "the chain", |d| {
        d.contains("Highlighted")
    });
    assert!(drawn.contains("Longest chain · 4"), "{drawn}");
    graph_click(app, "graph-find", "the find box", |d| {
        d.contains("graph-find-input")
    });
    app.json(&["click", "graph-find-input"]);
    app.json(&["type", "tax"]);
    app.json(&["key", "enter"]);
    let drawn = wait_tree(app, "graph", "the found task", |d| {
        d.contains("graph-fit-chain") && d.contains("t3 Show tax at checkout")
    });
    assert!(
        drawn.contains("graph-node-t3"),
        "Find moves to the Issues level:\n{drawn}"
    );

    // The zoom buttons move the view; fit frames the whole chart again.
    let zoom = |d: &str| {
        d.split("Chart at ")
            .nth(1)
            .and_then(|r| r.split('%').next())
            .and_then(|n| n.parse::<u32>().ok())
            .unwrap_or(0)
    };
    let before = zoom(&tree(app, "graph"));
    let drawn = graph_click(app, "graph-zoom-in", "a closer view", |d| zoom(d) > before);
    let closer = zoom(&drawn);
    graph_click(app, "graph-zoom-out", "a further view", |d| {
        zoom(d) < closer
    });
    graph_click(app, "graph-zoom-in", "a closer view again", |d| {
        zoom(d) == closer
    });
    graph_click(app, "graph-zoom-fit", "the whole chart", |d| {
        zoom(d) < closer
    });

    // The side panel's toggle.
    graph_click(app, "graph-inspector-toggle", "no side panel", |d| {
        !d.contains("graph-inspector\"")
    });
    shot
}

/// The Team view from the sidebar: with no teammates it says how to share
/// a project, not a blank page, and the top bar names it.
#[test]
#[ignore = "opens a window"]
fn the_team_view_says_how_to_share_a_project_when_there_is_no_team() {
    let Some(core) = TestCore::start("team_empty") else {
        return;
    };
    let app = App::open(Some(&core));
    app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");
    let side = wait_tree(&app, "sidebar", "the Team row", |t| t.contains("nav-team"));
    assert!(
        side.find("nav-threads") < side.find("nav-team")
            && side.find("nav-team") < side.find("nav-landing"),
        "Team sits between Threads and Landing:\n{side}"
    );
    app.json(&["click", "nav-team"]);
    let s = app.wait_for("the Team view", 20, |s| App::shows(s) == "team");
    assert_eq!(App::panel(&s, "team")["loadError"], Value::Null, "{s:#}");
    let drawn = wait_tree(&app, "team", "the empty state", |t| {
        t.contains("No teammates yet")
    });
    assert!(drawn.contains("project share"), "{drawn}");
    assert!(drawn.contains("team-settings"), "{drawn}");
    wait_tree(&app, "topbar", "the crumb", |t| t.contains("text \"Team\""));
    app.shot("team-empty.png");
    app.json(&["click", "team-settings"]);
    app.wait_for("Settings", 20, |s| App::shows(s) == "settings");
}

/// Copies the shipped Team mod (and Coming in) into the app folder with a
/// `source.js` that gives them two coworkers. Ada has a working session on
/// `task` at `address`, a blocked one on a core that needs an update (its
/// mail is refused, as the core refuses it), and one that ended half an
/// hour ago; Linus has none. Mail in the inbox from `seeder` reads as Ada's
/// agent's, from `address`, as the core stamps a teammate's (`who`), and
/// one message you sent to `address` failed; a test core cannot be on a
/// team. Threads reads the same inbox.
fn team_fixture(app: &App, task: &str, address: &str, seeder: &str) {
    for m in ["team", "comingin", "threads"] {
        let shipped = app.home().join(format!("shipped/mods/{m}"));
        for file in ["main.js", "ui.js"] {
            let text = std::fs::read_to_string(shipped.join(file)).unwrap();
            app.write(&format!("mods/{m}/{file}"), &text);
        }
    }
    let inbox = format!(
        r#"const lost = {{
  delivery: {{ id: "d-lost", message: "m-lost", recipient: "{address}", via: "direct", state: "failed", reason: "Ada Lovelace's session has ended", updatedAtMs: Date.now() }},
  message: {{ id: "m-lost", thread: "m-lost", from: "human:me", to: ["{address}"], kind: "message", body: "Are you still on the checkout bug?", createdAtMs: Date.now() - 60000 }},
}};
export function inbox(params) {{
  if ((params.state ?? []).includes("failed")) return Promise.resolve({{ items: params.recipient === "{address}" ? [lost] : [] }});
  return call("message.inbox", params).then((r) => ({{
    ...r,
    items: (r.items ?? []).map((x) => (x.message.from === "{seeder}" ? {{ ...x, message: {{ ...x.message, who: "Ada Lovelace", from: "{address}" }} }} : x)),
  }}));
}}
"#
    );
    let fixture = format!(
        r#"import {{ call }} from "dispatch";
const now = Date.now();
const ada = {{ remote: true, who: "Ada Lovelace", device: "dev-ada", machine: "m-ada", client: "claude", endedAtMs: null, waitingOn: null, run: null, label: null }};
export function teammates() {{
  return [
    {{ ...ada, id: "ada-1", task: "{task}", state: "working", startedAtMs: now - 12 * 60000, address: "{address}" }},
    {{ ...ada, id: "ada-2", label: "Fix the flaky test", state: "blocked", client: "codex", startedAtMs: now - 3 * 60000, address: "agent:dev-ada/old" }},
    {{ ...ada, id: "ada-0", label: "Earlier work", state: "ended", startedAtMs: now - 60 * 60000, endedAtMs: now - 30 * 60000 }},
  ];
}}
export function members() {{
  return Promise.resolve({{ teams: [{{ team: "tm-1", devices: [
    {{ id: "dev-me", name: "Grace Hopper", me: true, presence: null }},
    {{ id: "dev-ada", name: "Ada Lovelace", me: false, presence: {{ state: "online", sinceMs: now - 3600000 }} }},
    {{ id: "dev-linus", name: "Linus Torvalds", me: false, presence: {{ state: "offline", sinceMs: now - 7200000 }} }},
  ] }}] }});
}}
export function send(params) {{
  if (params.to[0] === "agent:dev-ada/old") return Promise.reject(new Error("conflict: Ada Lovelace needs to update Dispatch to get messages"));
  return call("message.send", params);
}}
{inbox}"#,
    );
    app.write("mods/team/source.js", &fixture);
    app.write("mods/threads/source.js", &fixture);
    app.write(
        "mods/comingin/source.js",
        &format!("import {{ call }} from \"dispatch\";\n{inbox}"),
    );
}

/// This core's operator, as `human:<operator>`, and the address of a
/// session it runs in a new terminal, standing in for Ada's agent.
fn team_addresses(core: &TestCore) -> (String, String) {
    let terminal = run_terminal(core, "ada-agent", Some("state=working"));
    let address = core.client().call("session.list", &json!({})).unwrap()["sessions"]
        .as_array()
        .unwrap()
        .iter()
        .find(|s| s["terminal"] == terminal.as_str())
        .unwrap()["address"]
        .as_str()
        .unwrap()
        .to_owned();
    let operator = address
        .trim_start_matches("agent:")
        .split('/')
        .next()
        .unwrap()
        .to_owned();
    (format!("human:{operator}"), address)
}

/// The Team mod over a teammate's sessions: its `source.js` swapped (as a
/// person's copy of the mod may) for one coworker, Ada, whose sessions are
/// on this core's board. Her card shows her name, presence and sessions;
/// Message sends to her session's address through the core and says so,
/// a refused address says why, and Note on task comments on the task.
#[test]
#[ignore = "opens a window"]
fn a_teammates_card_shows_their_sessions_and_messages_reach_the_core() {
    let Some(core) = TestCore::start("team_card") else {
        return;
    };
    let (project, ids) = board_fixture(&core);
    // Ada's agent is stood in for by a session on this core, so a message
    // to its address is one the core accepts.
    let (me, address) = team_addresses(&core);
    let c = core.client();
    let extra = [("DISPATCH_APP_PERSON", "Grace Hopper")];
    let app = App::open_with(&App::folder(), Some(&core), &extra);
    app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");

    team_fixture(&app, &ids[0], &address, &me);
    app.json(&["run", "panel.show", r#"{"mod":"team"}"#]);
    // The team list arrives a moment after the sessions.
    let card = wait_tree(&app, "team", "both cards", |t| {
        t.contains("Checkout fails on a saved card") && t.contains("Linus Torvalds")
    });
    for words in [
        "AL",
        "online",
        "working",
        "claude",
        "Fix the flaky test",
        "Earlier today",
        "Linus Torvalds",
        "offline",
        "No agents working right now.",
        "team-message-ada-1",
        "team-note-ada-1",
        "team-task-ada-1",
        "you can follow and write, not take over",
    ] {
        assert!(card.contains(words), "{words}:\n{card}");
    }
    assert!(
        !card.contains("Earlier work"),
        "ended sessions fold:\n{card}"
    );
    assert_eq!(App::panel(&app.status(), "team")["loadError"], Value::Null);

    // Message: the box opens under the session and Enter sends it.
    app.json(&["click", "team-message-ada-1"]);
    wait_tree(&app, "team", "the message box", |t| {
        t.contains("team-box") && t.contains("Their core runs it")
    });
    app.json(&["click", "team-box"]);
    app.json(&["type", "please rebase on main"]);
    app.shot("team-message.png");
    app.json(&["key", "enter"]);
    wait_tree(&app, "team", "the core's yes", |t| {
        t.contains("Sent to Ada Lovelace's agent.")
    });

    // A teammate whose core needs an update: the core's refusal, said as
    // what to do, under the session and as a toast.
    app.json(&["click", "team-message-ada-2"]);
    app.json(&["click", "team-box"]);
    app.json(&["type", "hello"]);
    app.json(&["key", "enter"]);
    wait_tree(&app, "team", "the core's refusal", |t| {
        t.contains(
            "text \"Ada Lovelace needs to update Dispatch to get messages. Ask them to update",
        )
    });
    assert!(s_ran(&app).contains("toast"), "{}", s_ran(&app));
    // What you sent that failed shows under the session it was for.
    let lost = wait_tree(&app, "team", "the failed message", |t| {
        t.contains("Not delivered: Ada Lovelace's session has ended")
    });
    assert!(
        lost.contains("Are you still on the checkout bug?"),
        "{lost}"
    );

    // Note on task: a comment on the task, through the core.
    app.json(&["click", "team-note-ada-1"]);
    app.json(&["click", "team-box"]);
    app.json(&["type", "watch the webhook retries"]);
    app.json(&["key", "enter"]);
    wait_tree(&app, "team", "the note", |t| {
        t.contains("Noted on the task")
    });
    let got = c
        .call("task.get", &json!({"project": project, "id": ids[0]}))
        .unwrap();
    assert!(
        got.to_string().contains("watch the webhook retries"),
        "{got:#}"
    );

    app.json(&["click", "team-earlier-ada-lovelace"]);
    wait_tree(&app, "team", "Earlier today unfolded", |t| {
        t.contains("Earlier work")
    });
    app.shot("team-card.png");
    app.json(&["run", "panel.show", r#"{"mod":"threads"}"#]);
    wait_tree(&app, "threads", "the failed message in Threads", |t| {
        t.contains("Not delivered") && t.contains("Are you still on the checkout bug?")
    });
    app.shot("team-threads.png");
    app.json(&["run", "panel.show", r#"{"mod":"team"}"#]);
    app.json(&["run", "settings.set", r#"{"path":"theme","value":"light"}"#]);
    app.wait_for("the light theme", 20, |s| s["layout"]["theme"] == "light");
    app.shot("team-card-light.png");
}

/// What a teammate wrote to you and nobody answered waits in Coming in and
/// on their Team card: who, their words, its choices and Reply. A choice
/// answers the question; a typed reply goes back through `message.reply`,
/// and either leaves the list.
#[test]
#[ignore = "opens a window"]
fn a_teammates_message_waits_on_you_until_you_reply() {
    let Some(core) = TestCore::start("team_mail") else {
        return;
    };
    let (_, ids) = board_fixture(&core);
    // Ada's agent, stood in for by a session on this core, writes to this
    // core's person: a question with choices, then a plain message.
    let bin = core.bin.display().to_string();
    let c = core.client();
    let operator = c.call("message.inbox", &json!({})).unwrap()["recipient"]
        .as_str()
        .unwrap()
        .to_owned();
    let script = format!(
        "{bin} message send --to {operator} --kind '\"question\"' --choices '[\"yes\",\"no\"]' --body 'Can I take the checkout bug?' && {bin} message send --to {operator} --body 'I pushed the retry fix; have a look when you can.' && {bin} message send --to {operator} --body 'FYI: CI is red on main.'; sleep 600"
    );
    let terminal = c
        .call(
            "terminal.run",
            &json!({"argv": ["sh", "-c", script], "name": "ada-agent"}),
        )
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let mut mail = Vec::new();
    for _ in 0..100 {
        mail = c.call("message.inbox", &json!({"limit": 10})).unwrap()["items"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        if mail.len() == 3 {
            break;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    let id_of = |body: &str| {
        mail.iter()
            .find(|x| x["message"]["body"] == body)
            .unwrap_or_else(|| panic!("{body} not in the inbox: {mail:?}"))["message"]["id"]
            .as_str()
            .unwrap()
            .to_owned()
    };
    let question = id_of("Can I take the checkout bug?");
    let note = id_of("I pushed the retry fix; have a look when you can.");
    let fyi = id_of("FYI: CI is red on main.");
    // What the core still has unread for the person.
    let unread = || c.call("message.inbox", &json!({})).unwrap()["items"].to_string();
    let address = mail[0]["message"]["from"].as_str().unwrap().to_owned();
    assert!(address.ends_with(&format!("/{terminal}")), "{address}");
    let extra = [("DISPATCH_APP_PERSON", "Grace Hopper")];
    let app = App::open_with(&App::folder(), Some(&core), &extra);
    app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");
    team_fixture(&app, &ids[0], &address, &address);

    // Coming in: both wait on you; a choice answers the question.
    let drawn = wait_tree(&app, "comingin", "the teammates' mail", |t| {
        t.contains("Teammates waiting on you") && t.contains("Can I take the checkout bug?")
    });
    for words in [
        "Ada Lovelace's agent",
        "wrote to you",
        "I pushed the retry fix",
    ] {
        assert!(drawn.contains(words), "{words}:\n{drawn}");
    }
    app.shot("team-comingin.png");
    app.json(&["click", &format!("mail-choice-{question}-0")]);
    wait_tree(&app, "comingin", "the answer", |t| {
        t.contains("Replied to Ada Lovelace.") && !t.contains("Can I take the checkout bug?")
    });
    let thread = c
        .call("message.thread", &json!({"message": question}))
        .unwrap();
    assert!(
        thread.to_string().contains("\"choice\":\"yes\""),
        "{thread:#}"
    );
    assert!(!unread().contains(&question), "answering read it");

    // Team: the other waits on Ada's card and her session; Reply answers it.
    app.json(&["run", "panel.show", r#"{"mod":"team"}"#]);
    let card = wait_tree(&app, "team", "the mail on Ada's card", |t| {
        t.contains("I pushed the retry fix")
    });
    assert!(card.contains("waiting on you"), "{card}");
    assert!(!card.contains("Can I take the checkout bug?"), "{card}");
    app.json(&["click", &format!("mail-reply-{note}")]);
    app.json(&["click", "mail-box"]);
    app.json(&["type", "Looks good, merging"]);
    app.shot("team-mail.png");
    app.json(&["key", "enter"]);
    wait_tree(&app, "team", "the reply", |t| {
        t.contains("Replied to Ada Lovelace.") && !t.contains("I pushed the retry fix")
    });
    let thread = c.call("message.thread", &json!({"message": note})).unwrap();
    assert!(
        thread.to_string().contains("Looks good, merging"),
        "{thread:#}"
    );
    assert!(!unread().contains(&note), "replying read it");

    // Mark handled reads it without an answer.
    app.json(&["click", &format!("mail-handled-{fyi}")]);
    wait_tree(&app, "team", "the message handled", |t| {
        t.contains("Marked handled.") && !t.contains("CI is red on main")
    });
    assert!(!unread().contains(&fyi), "{}", unread());

    threads_keep_mail(&app, &core, &operator, &question, &note);
}

/// Threads after the person answered Ada: every thread is still listed, the
/// open one names the person "You" and draws no empty text, and new mail
/// shows within two seconds of reaching the core.
fn threads_keep_mail(app: &App, core: &TestCore, operator: &str, question: &str, note: &str) {
    let c = core.client();
    let bin = core.bin.display().to_string();
    // Threads keeps every thread, read and answered ones too.
    app.json(&["run", "panel.show", r#"{"mod":"threads"}"#]);
    wait_tree(app, "threads", "every thread", |t| {
        t.contains("Looks good, merging") || t.contains("I pushed the retry fix")
    });
    wait_tree(app, "threads", "the read threads", |t| {
        t.contains("FYI: CI is red on main.") && t.contains(&format!("thread-{question}"))
    });
    // The open thread names the sender and draws no empty text beside it.
    app.json(&["click", &format!("thread-{note}")]);
    let open = wait_tree(app, "threads", "the open thread", |t| {
        t.contains("Looks good, merging") && t.contains("text \"You\"")
    });
    assert!(!open.contains("text \"\""), "an empty text:\n{open}");
    app.shot("team-threads-read.png");

    // New mail shows soon after it reaches the core: the feed says mail
    // moved, and the view reads the inbox at once.
    let ping = "Ping: are you around?";
    c.call(
        "terminal.run",
        &json!({"argv": ["sh", "-c", format!("{bin} message send --to {operator} --body '{ping}'; sleep 600")], "name": "pinger"}),
    )
    .unwrap();
    for _ in 0..100 {
        if c.call("message.inbox", &json!({}))
            .unwrap()
            .to_string()
            .contains(ping)
        {
            break;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    let arrived = std::time::Instant::now();
    wait_tree(app, "threads", "the new mail", |t| t.contains(ping));
    let took = arrived.elapsed();
    assert!(
        took < Duration::from_secs(2),
        "new mail took {took:?} to show"
    );
}

/// Copies the shipped `name` mod into the app folder with `source` as its
/// `source.js`, so the test decides where it reads teammates from.
fn mod_with_source(app: &App, name: &str, source: &str) {
    let shipped = app.home().join(format!("shipped/mods/{name}"));
    for file in ["main.js", "ui.js"] {
        let text = std::fs::read_to_string(shipped.join(file)).unwrap();
        app.write(&format!("mods/{name}/{file}"), &text);
    }
    app.write(&format!("mods/{name}/source.js"), source);
}

/// A run on this core of "Retry the webhooks" that says a word, then asks
/// to run `cargo test` and waits: its task, its id and its session's address.
fn blocked_run(core: &TestCore, fake: &std::path::Path) -> (String, String, String) {
    let repo = git_repo(core);
    let c = core.client();
    c.call("project.add", &json!({"path": repo, "name": "p"}))
        .unwrap();
    let task = c
        .call(
            "task.create",
            &json!({"project": "p", "title": "Retry the webhooks", "status": "ready"}),
        )
        .unwrap()["task"]["id"]
        .as_str()
        .unwrap()
        .to_owned();
    let script = core.folder("scripts").join("run.json");
    std::fs::write(
        &script,
        json!({"work": [
            {"say": "Adding the retry loop."},
            {"tool": "Bash", "input": {"command": "cargo test"}, "ask": true},
            {"say": "Done."},
        ]})
        .to_string(),
    )
    .unwrap();
    let run = c
        .call(
            "run.start",
            &json!({"project": "p", "task": task, "agent": "claude", "program": fake,
                    "env": {"DISPATCH_FAKE_SCRIPT": script}}),
        )
        .unwrap()["id"]
        .as_str()
        .unwrap()
        .to_owned();
    // Wait for the approval, and read the run's session address.
    let mut address = String::new();
    for _ in 0..150 {
        let log = c.call("run.log", &json!({"run": run})).unwrap().to_string();
        let r = c.call("run.get", &json!({"run": run})).unwrap();
        if let Some(sid) = r["session"].as_str()
            && log.contains("asked a person")
        {
            let list = c.call("session.list", &json!({})).unwrap();
            address = list["sessions"]
                .as_array()
                .unwrap()
                .iter()
                .find(|s| s["id"] == sid)
                .map(|s| s["address"].as_str().unwrap_or_default().to_owned())
                .unwrap_or_default();
            if !address.is_empty() {
                break;
            }
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    assert!(!address.is_empty(), "the run never asked");
    (task, run, address)
}

/// A teammate's run, followed from the Team view: the run view reads it
/// (its log, live, through `runLog`), names whose it is and says their core
/// runs it, offers no merge or approval, and Message writes to the agent.
/// Neither view shows the core's ids: an approval the run asked for reads
/// as "Waiting on Ada Lovelace's approval to run …". The run is this core's
/// own, offered to both mods as Ada's (a test core cannot be on a team).
#[test]
#[ignore = "opens a window"]
fn a_teammates_run_reads_along_without_ids_or_controls() {
    let Some(core) = TestCore::start("team_run") else {
        return;
    };
    let Some(fake) = fake_agent(&core, "team_run") else {
        return;
    };
    let (task, run, address) = blocked_run(&core, &fake);

    let app = App::open_with(
        &App::folder(),
        Some(&core),
        &[("DISPATCH_APP_PERSON", "Grace Hopper")],
    );
    app.wait_for("the core", 30, |s| s["core"]["state"] == "connected");
    let ada = format!(
        r#"{{ id: "ada-r", remote: true, who: "Ada Lovelace", device: "dev-ada", machine: "m-ada", client: "claude", task: "{task}", run: "{run}", state: "blocked", waitingOn: "m-0123456789abcdef", label: null, startedAtMs: Date.now() - 5 * 60000, endedAtMs: null, address: "{address}" }}"#
    );
    mod_with_source(
        &app,
        "team",
        &format!(
            r#"import {{ call }} from "dispatch";
export function teammates() {{ return [{ada}]; }}
export function members() {{ return Promise.resolve({{ teams: [] }}); }}
export function inbox(params) {{ return call("message.inbox", params); }}
export function send(params) {{ return call("message.send", params); }}
"#
        ),
    );
    mod_with_source(
        &app,
        "run",
        &format!(
            "export function localRuns() {{ return []; }}\nexport function teammates() {{ return [{ada}]; }}\n"
        ),
    );

    app.json(&["run", "panel.show", r#"{"mod":"team"}"#]);
    let card = wait_tree(&app, "team", "the approval in words", |t| {
        t.contains("Waiting on Ada Lovelace's approval to run cargo test")
    });
    assert!(card.contains("waiting on Ada Lovelace's answer"), "{card}");
    for id in ["m-0123456789abcdef", "(m-", "(g-", "asked a person"] {
        assert!(!card.contains(id), "{id}:\n{card}");
    }

    app.json(&["click", "team-follow-ada-r"]);
    let s = app.wait_for("the run view", 20, |s| App::shows(s) == "run");
    assert_eq!(App::panel(&s, "run")["loadError"], Value::Null);
    let view = wait_tree(&app, "run", "Ada's run, read-only", |t| {
        t.contains("Adding the retry loop.") && t.contains("Ada Lovelace's run")
    });
    for words in [
        "Retry the webhooks",
        "blocked",
        "Ada Lovelace's core runs this agent",
        "run-their-message",
    ] {
        assert!(view.contains(words), "{words}:\n{view}");
    }
    // No merge, approval or new-run controls, and no box until Message.
    for control in ["Merge", "Start a new run", "Approve", "No run ", "run-box"] {
        assert!(!view.contains(control), "{control}:\n{view}");
    }
    app.json(&["click", "run-their-message"]);
    app.json(&["click", "run-box"]);
    app.json(&["type", "Approve it yourself when CI passes"]);
    app.shot("team-run.png");
    app.json(&["key", "enter"]);
    wait_tree(&app, "run", "the message sent", |t| {
        t.contains("Sent to Ada Lovelace's agent.")
    });
}
