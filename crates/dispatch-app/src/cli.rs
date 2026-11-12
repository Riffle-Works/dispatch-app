//! The command line: everything an agent (or a person) needs to drive the
//! window without seeing it. All but `commands` and `ls` talk to the running
//! window through its control socket.

use std::path::PathBuf;

use app_core::AppHome;
use app_core::commands::{self, Source};
use serde_json::{Value, json};

use crate::control;

pub const USAGE: &str = "\
Usage: dispatch-app [command]

  (none), open          Open the window.
  status                What the window shows: layout, panels, core, errors.
  ls                    Mods and layouts, yours and shipped, and any errors.
  commands              Every command a mod, key or `run` can call.
  check <mod>           Load a mod and draw it once; say why not.
  tree <mod>            What a mounted mod drew, as text: its elements and their words.
  shot [file.png]       A screenshot of the window alone (default dispatch-app.png).
  run <command> [json]  Run a command, such as `run task.open '{\"project\":\"p\",\"id\":\"t\"}'`.
  key <keys>            Press keys in the window, such as `key 'g t'` or `key cmd-escape`.
  type <text>           Type text into whatever has the keyboard, such as a mod's text box.
  click <mark>          Click the middle of the element a mod marked with `Mark.new(<mark>)`.
  quit                  Close the window.

Add --json for JSON. The app folder is $DISPATCH_APP_HOME, else ~/.config/dispatch-app;
its AGENTS.md says how to write a mod.";

/// Runs a subcommand; returns the process's exit code.
pub fn main(args: &[String]) -> i32 {
    let json_out = args.iter().any(|a| a == "--json");
    let args: Vec<&str> = args
        .iter()
        .map(String::as_str)
        .filter(|a| *a != "--json")
        .collect();
    let home = AppHome::from_env();
    let result = match args.as_slice() {
        ["status"] => ask(&home, &json!({"op": "status"})),
        ["ls"] => Ok(ls(&home)),
        ["commands"] => Ok(command_list()),
        ["check", name] => check(&home, name),
        ["tree", name] => ask(&home, &json!({"op": "tree", "mod": name})),
        ["shot", rest @ ..] => shot(&home, rest.first().copied().unwrap_or("dispatch-app.png")),
        ["run", name, rest @ ..] => {
            let args = match rest.first() {
                Some(text) => {
                    serde_json::from_str(text).map_err(|e| format!("arguments must be JSON: {e}"))
                }
                None => Ok(Value::Null),
            };
            args.and_then(|a| ask(&home, &json!({"op": "run", "command": name, "args": a})))
        }
        ["key", keys @ ..] if !keys.is_empty() => {
            ask(&home, &json!({"op": "key", "keys": keys.join(" ")}))
        }
        ["type", words @ ..] if !words.is_empty() => {
            ask(&home, &json!({"op": "type", "text": words.join(" ")}))
        }
        ["click", mark] => ask(&home, &json!({"op": "click", "mark": mark})),
        ["quit"] => ask(&home, &json!({"op": "quit"})),
        ["help" | "-h" | "--help"] => {
            println!("{USAGE}");
            return 0;
        }
        _ => {
            eprintln!("{USAGE}");
            return 64;
        }
    };
    match result {
        Ok(v) => {
            print(&v, json_out, args.first().copied().unwrap_or(""));
            if args.first() == Some(&"check") && v["drew"] == false || v["loaded"] == false {
                return 1;
            }
            0
        }
        Err(e) => {
            if json_out {
                println!("{}", json!({"error": e}));
            } else {
                eprintln!("dispatch-app: {e}");
            }
            1
        }
    }
}

fn ask(home: &AppHome, body: &Value) -> Result<Value, String> {
    control::ask(&home.socket(), body)
}

fn ls(home: &AppHome) -> Value {
    let running = control::ask(&home.socket(), &json!({"op": "status"})).ok();
    let panel = |name: &str| {
        running.as_ref().and_then(|s| {
            s["panels"]
                .as_array()?
                .iter()
                .find(|p| p["mod"] == name)
                .cloned()
        })
    };
    let mods: Vec<Value> = home
        .mods()
        .into_iter()
        .map(|e| {
            let p = panel(&e.name);
            json!({
                "name": e.name, "origin": e.origin, "overrides": e.overrides, "path": e.path, "error": e.error,
                "inLayout": p.is_some(), "visible": p.as_ref().map(|p| p["visible"].clone()),
            })
        })
        .collect();
    let layouts: Vec<Value> = home
        .layouts()
        .into_iter()
        .map(|e| {
            let current = running.as_ref().is_some_and(|s| s["layout"]["name"] == e.name.as_str());
            json!({"name": e.name, "origin": e.origin, "overrides": e.overrides, "path": e.path, "error": e.error, "current": current})
        })
        .collect();
    json!({"home": home.root, "running": running.is_some(), "mods": mods, "layouts": layouts})
}

fn command_list() -> Value {
    Value::Array(
        commands::list()
            .into_iter()
            .map(|c| {
                json!({
                    "name": c.name,
                    "source": if c.source == Source::App { "app" } else { "core" },
                    "summary": c.summary,
                    "args": c.args.iter().map(|a| json!({"name": a.name, "type": a.ty.name(), "required": a.required, "doc": a.doc})).collect::<Vec<_>>(),
                })
            })
            .collect(),
    )
}

fn check(home: &AppHome, name: &str) -> Result<Value, String> {
    let name = if PathBuf::from(name).is_dir() {
        std::fs::canonicalize(name)
            .map_err(|e| e.to_string())?
            .display()
            .to_string()
    } else {
        name.to_owned()
    };
    ask(home, &json!({"op": "check", "mod": name}))
}

fn shot(home: &AppHome, out: &str) -> Result<Value, String> {
    let status = ask(home, &json!({"op": "status"}))?;
    let pid = status["pid"]
        .as_u64()
        .and_then(|p| u32::try_from(p).ok())
        .ok_or("the window did not say its pid")?;
    let out = PathBuf::from(out);
    crate::shot::capture(pid, &out)?;
    Ok(json!({"shot": out, "pid": pid}))
}

/// Prints a result: JSON with --json, else something short for a person.
fn print(v: &Value, json_out: bool, command: &str) {
    if json_out {
        println!("{}", serde_json::to_string_pretty(v).unwrap_or_default());
        return;
    }
    match command {
        "commands" => {
            for c in v.as_array().into_iter().flatten() {
                let args: Vec<String> = c["args"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .map(|a| {
                        format!(
                            "{}{}",
                            a["name"].as_str().unwrap_or(""),
                            if a["required"] == true { "" } else { "?" }
                        )
                    })
                    .collect();
                println!(
                    "{:<24} {:<5} {}  ({})",
                    c["name"].as_str().unwrap_or(""),
                    c["source"].as_str().unwrap_or(""),
                    c["summary"].as_str().unwrap_or(""),
                    args.join(", ")
                );
            }
        }
        "ls" => {
            println!(
                "app folder: {} ({})",
                v["home"].as_str().unwrap_or(""),
                if v["running"] == true {
                    "window open"
                } else {
                    "no window"
                }
            );
            for (title, key) in [("mods", "mods"), ("layouts", "layouts")] {
                println!("{title}:");
                for e in v[key].as_array().into_iter().flatten() {
                    let mut notes = vec![e["origin"].as_str().unwrap_or("").to_owned()];
                    if e["overrides"] == true {
                        notes.push("replaces the shipped one".into());
                    }
                    if e["current"] == true {
                        notes.push("in use".into());
                    }
                    if e["visible"] == true {
                        notes.push("shown".into());
                    } else if e["inLayout"] == true {
                        notes.push("placed".into());
                    }
                    if let Some(err) = e["error"].as_str() {
                        notes.push(format!(
                            "ERROR: {}",
                            err.lines().find(|l| !l.trim().is_empty()).unwrap_or("")
                        ));
                    }
                    println!(
                        "  {:<16} {}",
                        e["name"].as_str().unwrap_or(""),
                        notes.join(", ")
                    );
                }
            }
        }
        "tree" => println!("{}", v["tree"].as_str().unwrap_or("")),
        _ => println!("{}", serde_json::to_string_pretty(v).unwrap_or_default()),
    }
}
