//! Every action is a named command with typed arguments. Mods (`dispatch.run`),
//! keys (`keys.json`), the command line (`dispatch-app run`) and the palette all
//! call the same ones, through `parse`.
//!
//! There are two kinds. The app's own commands are the `APP` table below and
//! the `AppCommand` they parse into. Every method of the core is a command too,
//! named as the core names it (`task.set`), with its params from the schema;
//! those are forwarded to the core as they are. `list` is the one list of both,
//! and `docs/commands.md` is generated from it.

use std::fmt::Write as _;

use serde_json::{Map, Value};

/// A JSON type an argument must have.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ty {
    String,
    Integer,
    Number,
    Boolean,
    Object,
    Array,
    Any,
}

impl Ty {
    fn from_json_name(name: &str) -> Ty {
        match name {
            "string" => Ty::String,
            "integer" => Ty::Integer,
            "number" => Ty::Number,
            "boolean" => Ty::Boolean,
            "object" => Ty::Object,
            "array" => Ty::Array,
            _ => Ty::Any,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Ty::String => "string",
            Ty::Integer => "integer",
            Ty::Number => "number",
            Ty::Boolean => "boolean",
            Ty::Object => "object",
            Ty::Array => "array",
            Ty::Any => "any",
        }
    }

    fn accepts(self, v: &Value) -> bool {
        match self {
            Ty::String => v.is_string(),
            Ty::Integer => v.is_i64() || v.is_u64(),
            Ty::Number => v.is_number(),
            Ty::Boolean => v.is_boolean(),
            Ty::Object => v.is_object(),
            Ty::Array => v.is_array(),
            Ty::Any => true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Arg {
    pub name: &'static str,
    pub ty: Ty,
    pub required: bool,
    pub doc: &'static str,
}

/// Where a command runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Source {
    /// The app does it.
    App,
    /// It is a method of the core, called as it is.
    Core,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Command {
    pub name: &'static str,
    pub summary: &'static str,
    pub args: Vec<Arg>,
    pub source: Source,
}

const fn req(name: &'static str, ty: Ty, doc: &'static str) -> Arg {
    Arg {
        name,
        ty,
        required: true,
        doc,
    }
}

const fn opt(name: &'static str, ty: Ty, doc: &'static str) -> Arg {
    Arg {
        name,
        ty,
        required: false,
        doc,
    }
}

/// The app's own commands: name, summary, arguments.
const APP: &[(&str, &str, &[Arg])] = &[
    (
        "app.area",
        "Go into Customize, the area for changing this app, or back to work. Without `area`, switch between the two.",
        &[opt("area", Ty::String, "`customize` or `work`.")],
    ),
    (
        "app.addProject",
        "Choose a folder and add it to the core as a project.",
        &[],
    ),
    (
        "app.customize",
        "Ask your coding agent to change this app: start it in a terminal in the app folder with your words, and show the terminal.",
        &[
            req("prompt", Ty::String, "What to change, in your words."),
            opt(
                "agent",
                Ty::String,
                "`claude` (the default) or `codex`: the program started.",
            ),
        ],
    ),
    ("app.quit", "Close the window. The core keeps running.", &[]),
    (
        "app.revert",
        "Put the shipped file back: move your copy of a mod, theme, layout, keys.json or settings.json aside (kept under state/reverted/; `app.undo` brings it back).",
        &[
            req(
                "kind",
                Ty::String,
                "`mod`, `theme`, `layout`, `keys` or `settings`.",
            ),
            opt(
                "name",
                Ty::String,
                "The mod's, theme's or layout's name; not for keys or settings.",
            ),
        ],
    ),
    (
        "app.undo",
        "Undo a change Customize saw in the app folder: put each file back as it was before.",
        &[req(
            "change",
            Ty::Integer,
            "The change's number, from `changes()`.",
        )],
    ),
    (
        "hub.install",
        "Install a mod from the hub at the commit it is pinned to; the Hub panel shows its code first.",
        &[
            req("id", Ty::String, "The mod's hub id."),
            opt(
                "commit",
                Ty::String,
                "The commit the person read; refused when the list now pins another.",
            ),
        ],
    ),
    (
        "hub.preview",
        "Download a hub mod and show every file of it in the Hub panel, without installing it.",
        &[req("id", Ty::String, "The mod's hub id.")],
    ),
    ("hub.refresh", "Read the hub's list of mods again.", &[]),
    (
        "hub.remove",
        "Remove a mod the hub installed.",
        &[req("id", Ty::String, "The mod's hub id.")],
    ),
    (
        "browser.open",
        "Open an https address in the person's browser, such as a sign-in page.",
        &[req("url", Ty::String, "The address; only https.")],
    ),
    (
        "clipboard.copy",
        "Put text on the clipboard.",
        &[req("text", Ty::String, "What to copy.")],
    ),
    (
        "core.retry",
        "Look for a core now instead of in a few seconds.",
        &[],
    ),
    (
        "layout.reset",
        "Go back to the default layout. Bound to cmd-escape, which nothing can rebind.",
        &[],
    ),
    (
        "layout.use",
        "Arrange the window by another layout file.",
        &[req(
            "name",
            Ty::String,
            "A layout's name: `layouts/<name>.json`.",
        )],
    ),
    (
        "mod.reload",
        "Load a mod again from its files.",
        &[req("name", Ty::String, "The mod's folder name.")],
    ),
    (
        "panel.back",
        "Show the panel shown before the current one, in the same place.",
        &[],
    ),
    (
        "panel.show",
        "Show a mod where the layout keeps it, with arguments the mod reads through `args()`.",
        &[
            req("mod", Ty::String, "The mod's name."),
            opt("args", Ty::Object, "What the mod should show."),
        ],
    ),
    (
        "run.open",
        "Open a run's view: what its agent said and did, its approvals and its diff.",
        &[req("run", Ty::String, "The run's id.")],
    ),
    (
        "session.open",
        "Open a session: its run's view when an agent run holds it and the layout has the run view, else its terminal.",
        &[req("id", Ty::String, "The session's id.")],
    ),
    (
        "settings.set",
        "Change one setting in your settings.json: layout, theme, zoom, font.*, sounds.*, window.title or motion.reduce, never core.*.",
        &[
            req(
                "path",
                Ty::String,
                "Keys separated by dots, such as `font.size`.",
            ),
            opt(
                "value",
                Ty::Any,
                "The new value; `null` or none goes back to the shipped one.",
            ),
        ],
    ),
    (
        "task.open",
        "Open a task's page.",
        &[
            req("project", Ty::String, "The task's project id."),
            req("id", Ty::String, "The task's id."),
        ],
    ),
    (
        "terminal.open",
        "Show a terminal in the terminal pane and attach to it.",
        &[
            req("terminal", Ty::String, "The terminal's id."),
            opt(
                "mod",
                Ty::String,
                "A mod that draws terminals to show it in instead, such as `customize`.",
            ),
        ],
    ),
    (
        "toast",
        "Show a short notice in the corner of the window.",
        &[
            req("title", Ty::String, "What happened."),
            opt("body", Ty::String, "More detail."),
            opt(
                "level",
                Ty::String,
                "`info`, `success`, `warning` or `error`.",
            ),
        ],
    ),
    (
        "update.check",
        "Look for a newer Dispatch now; the app also looks when it opens and every few hours.",
        &[],
    ),
    (
        "update.install",
        "Download the newer Dispatch, check that Dispatch signed it, replace this app with it, restart the core on it and reopen the window. Running agents keep running.",
        &[],
    ),
    ("zoom.in", "Make everything bigger.", &[]),
    ("zoom.out", "Make everything smaller.", &[]),
    ("zoom.reset", "Go back to the shipped zoom.", &[]),
];

/// The areas `app.area` switches between.
pub const AREAS: &[&str] = &["customize", "work"];

/// The coding agents `app.customize` may start: a mod names one, never a program.
pub const CUSTOMIZERS: &[&str] = &["claude", "codex"];

/// An app command with its arguments read.
#[derive(Debug, Clone, PartialEq)]
pub enum AppCommand {
    AddProject,
    /// `None` switches between the two.
    Area {
        area: Option<String>,
    },
    Customize {
        prompt: String,
        agent: Option<String>,
    },
    Quit,
    Revert {
        kind: String,
        name: String,
    },
    Undo {
        change: u64,
    },
    HubInstall {
        id: String,
        commit: Option<String>,
    },
    HubPreview {
        id: String,
    },
    HubRefresh,
    HubRemove {
        id: String,
    },
    BrowserOpen {
        url: String,
    },
    ClipboardCopy {
        text: String,
    },
    CoreRetry,
    LayoutReset,
    LayoutUse {
        name: String,
    },
    ModReload {
        name: String,
    },
    PanelBack,
    PanelShow {
        name: String,
        args: Value,
    },
    RunOpen {
        run: String,
    },
    SessionOpen {
        id: String,
    },
    SettingsSet {
        path: String,
        value: Value,
    },
    TaskOpen {
        project: String,
        id: String,
    },
    TerminalOpen {
        terminal: String,
        /// The mod to show it in; the terminal pane when none.
        name: Option<String>,
    },
    Toast {
        title: String,
        body: Option<String>,
        level: Option<String>,
    },
    UpdateCheck,
    UpdateInstall,
    ZoomIn,
    ZoomOut,
    ZoomReset,
}

/// A command ready to run.
#[derive(Debug, Clone, PartialEq)]
pub enum Invocation {
    App(AppCommand),
    /// A core method and its params, already checked against the schema.
    Core {
        method: String,
        params: Value,
    },
}

/// Every command, the app's first, each list sorted by name.
pub fn list() -> Vec<Command> {
    let mut out: Vec<Command> = APP
        .iter()
        .map(|(name, summary, args)| Command {
            name,
            summary,
            args: args.to_vec(),
            source: Source::App,
        })
        .collect();
    let mut core: Vec<Command> = core_client::METHODS
        .iter()
        .filter(|m| !APP.iter().any(|(n, _, _)| *n == m.name))
        .map(|m| Command {
            name: m.name,
            summary: m.summary,
            args: m
                .params
                .iter()
                .map(|p| Arg {
                    name: p.name,
                    ty: Ty::from_json_name(p.ty),
                    required: p.required,
                    doc: p.doc,
                })
                .collect(),
            source: Source::Core,
        })
        .collect();
    core.sort_by_key(|c| c.name);
    out.extend(core);
    out
}

/// The command with this name.
pub fn find(name: &str) -> Option<Command> {
    list().into_iter().find(|c| c.name == name)
}

/// Checks `args` against a command's arguments: every required one present,
/// each of its type, and none it does not take.
pub fn check(command: &Command, args: &Value) -> Result<(), String> {
    let empty = Map::new();
    let given = match args {
        Value::Object(o) => o,
        Value::Null => &empty,
        _ => return Err(format!("`{}` takes an object of arguments", command.name)),
    };
    for a in &command.args {
        match given.get(a.name) {
            None | Some(Value::Null) if a.required => {
                return Err(format!(
                    "`{}` needs `{}` ({})",
                    command.name,
                    a.name,
                    a.ty.name()
                ));
            }
            Some(v) if !v.is_null() && !a.ty.accepts(v) => {
                return Err(format!(
                    "`{}`'s `{}` must be {}, not {v}",
                    command.name,
                    a.name,
                    a.ty.name()
                ));
            }
            _ => {}
        }
    }
    if let Some(extra) = given
        .keys()
        .find(|k| !command.args.iter().any(|a| a.name == k.as_str()))
    {
        let takes: Vec<&str> = command.args.iter().map(|a| a.name).collect();
        return Err(format!(
            "`{}` does not take `{extra}` (it takes: {})",
            command.name,
            takes.join(", ")
        ));
    }
    Ok(())
}

/// Reads a command by name and arguments, ready to run.
pub fn parse(name: &str, args: &Value) -> Result<Invocation, String> {
    let command = find(name)
        .ok_or_else(|| format!("no command `{name}`; `dispatch-app commands` lists them"))?;
    check(&command, args)?;
    if command.source == Source::Core {
        let params = if args.is_null() {
            Value::Object(Map::new())
        } else {
            args.clone()
        };
        return Ok(Invocation::Core {
            method: name.to_owned(),
            params,
        });
    }
    let s = |k: &str| {
        args.get(k)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned()
    };
    let maybe = |k: &str| args.get(k).and_then(Value::as_str).map(str::to_owned);
    let app = match name {
        "app.addProject" => AppCommand::AddProject,
        "app.area" | "app.revert" | "app.undo" => area_command(name, args)?,
        "app.customize" => {
            let agent = maybe("agent");
            if let Some(a) = agent.as_deref().filter(|a| !CUSTOMIZERS.contains(a)) {
                return Err(format!(
                    "`app.customize` runs `claude` or `codex`, not `{a}`"
                ));
            }
            if s("prompt").trim().is_empty() {
                return Err("`app.customize` needs words in `prompt`".into());
            }
            AppCommand::Customize {
                prompt: s("prompt"),
                agent,
            }
        }
        "app.quit" => AppCommand::Quit,
        "hub.install" => AppCommand::HubInstall {
            id: s("id"),
            commit: maybe("commit"),
        },
        "hub.preview" => AppCommand::HubPreview { id: s("id") },
        "hub.refresh" => AppCommand::HubRefresh,
        "hub.remove" => AppCommand::HubRemove { id: s("id") },
        "browser.open" => {
            let url = s("url");
            if !url.starts_with("https://") {
                return Err(format!("`browser.open` opens https addresses, not `{url}`"));
            }
            AppCommand::BrowserOpen { url }
        }
        "clipboard.copy" => AppCommand::ClipboardCopy { text: s("text") },
        "core.retry" => AppCommand::CoreRetry,
        "layout.reset" => AppCommand::LayoutReset,
        "layout.use" => AppCommand::LayoutUse { name: s("name") },
        "mod.reload" => AppCommand::ModReload { name: s("name") },
        "panel.back" => AppCommand::PanelBack,
        "panel.show" => AppCommand::PanelShow {
            name: s("mod"),
            args: args
                .get("args")
                .cloned()
                .filter(|v| !v.is_null())
                .unwrap_or_else(|| Value::Object(Map::new())),
        },
        "run.open" => AppCommand::RunOpen { run: s("run") },
        "session.open" => AppCommand::SessionOpen { id: s("id") },
        "settings.set" => {
            let path = s("path");
            crate::settings::check_settable(&path)?;
            AppCommand::SettingsSet {
                path,
                value: args["value"].clone(),
            }
        }
        "task.open" => AppCommand::TaskOpen {
            project: s("project"),
            id: s("id"),
        },
        "terminal.open" => AppCommand::TerminalOpen {
            terminal: s("terminal"),
            name: maybe("mod"),
        },
        "toast" => AppCommand::Toast {
            title: s("title"),
            body: maybe("body"),
            level: maybe("level"),
        },
        "update.check" => AppCommand::UpdateCheck,
        "update.install" => AppCommand::UpdateInstall,
        "zoom.in" => AppCommand::ZoomIn,
        "zoom.out" => AppCommand::ZoomOut,
        "zoom.reset" => AppCommand::ZoomReset,
        other => return Err(format!("`{other}` is listed but not handled")),
    };
    Ok(Invocation::App(app))
}

/// Customize's commands: going in and out, undo, and back to shipped.
fn area_command(name: &str, args: &Value) -> Result<AppCommand, String> {
    let maybe = |k: &str| args.get(k).and_then(Value::as_str).map(str::to_owned);
    Ok(match name {
        "app.area" => {
            let area = maybe("area");
            if let Some(a) = area.as_deref().filter(|a| !AREAS.contains(a)) {
                return Err(format!("`app.area` is `customize` or `work`, not `{a}`"));
            }
            AppCommand::Area { area }
        }
        "app.revert" => {
            let kind = maybe("kind").unwrap_or_default();
            if !["mod", "theme", "layout", "keys", "settings"].contains(&kind.as_str()) {
                return Err(format!(
                    "`app.revert`'s kind is mod, theme, layout, keys or settings, not `{kind}`"
                ));
            }
            let name = maybe("name").unwrap_or_else(|| kind.clone());
            if !crate::layout::valid_name(&name) {
                return Err(format!("`{name}` is not a name"));
            }
            AppCommand::Revert { kind, name }
        }
        _ => AppCommand::Undo {
            change: args["change"].as_u64().unwrap_or_default(),
        },
    })
}

/// The command reference as Markdown, the content of `docs/commands.md`.
pub fn reference() -> String {
    let mut out = String::from(
        "# Commands\n\nGenerated from the app's command table and the core's schema by `just generate`. \
         Mods call these with `run(name, args)`, keys bind them in `keys.json`, and \
         `dispatch-app run <name> [json]` runs one from a shell.\n",
    );
    for (title, source) in [
        ("The app's commands", Source::App),
        ("The core's methods", Source::Core),
    ] {
        write!(
            out,
            "\n## {title}\n\n| Command | Arguments | Does |\n| --- | --- | --- |\n"
        )
        .expect("write to a String");
        for c in list().into_iter().filter(|c| c.source == source) {
            let args: Vec<String> = c
                .args
                .iter()
                .map(|a| {
                    format!(
                        "`{}{}`: {}",
                        a.name,
                        if a.required { "" } else { "?" },
                        a.ty.name()
                    )
                })
                .collect();
            let summary = c.summary.replace('|', "\\|").replace('\n', " ");
            writeln!(out, "| `{}` | {} | {summary} |", c.name, args.join(", "))
                .expect("write to a String");
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn customize_s_commands_read_their_arguments() {
        assert_eq!(
            parse("app.area", &json!({})),
            Ok(Invocation::App(AppCommand::Area { area: None }))
        );
        assert!(parse("app.area", &json!({"area": "customize"})).is_ok());
        assert!(parse("app.area", &json!({"area": "play"})).is_err());
        assert_eq!(
            parse("app.undo", &json!({"change": 4})),
            Ok(Invocation::App(AppCommand::Undo { change: 4 }))
        );
        assert!(parse("app.undo", &json!({})).is_err());
        assert_eq!(
            parse("app.revert", &json!({"kind": "keys"})),
            Ok(Invocation::App(AppCommand::Revert {
                kind: "keys".into(),
                name: "keys".into()
            }))
        );
        assert!(parse("app.revert", &json!({"kind": "mod", "name": "../x"})).is_err());
        assert!(parse("app.revert", &json!({"kind": "folder", "name": "x"})).is_err());
        assert_eq!(
            parse(
                "terminal.open",
                &json!({"terminal": "t1", "mod": "customize"})
            ),
            Ok(Invocation::App(AppCommand::TerminalOpen {
                terminal: "t1".into(),
                name: Some("customize".into())
            }))
        );
    }

    #[test]
    fn every_listed_app_command_parses_into_its_own_variant() {
        for c in list().iter().filter(|c| c.source == Source::App) {
            let mut args = Map::new();
            for a in c.args.iter().filter(|a| a.required) {
                let v = match a.ty {
                    Ty::String if a.name == "path" => json!("zoom"),
                    Ty::String if a.name == "url" => json!("https://linear.app"),
                    Ty::String if a.name == "kind" => json!("mod"),
                    Ty::String => json!("x"),
                    Ty::Object => json!({}),
                    Ty::Integer | Ty::Number => json!(1),
                    Ty::Boolean => json!(true),
                    Ty::Array => json!([]),
                    Ty::Any => json!(null),
                };
                args.insert(a.name.into(), v);
            }
            let got = parse(c.name, &Value::Object(args));
            assert!(matches!(got, Ok(Invocation::App(_))), "{}: {got:?}", c.name);
        }
    }

    #[test]
    fn the_browser_opens_only_https_addresses() {
        for url in [
            "http://linear.app",
            "file:///etc/passwd",
            "javascript:alert(1)",
        ] {
            assert!(
                parse("browser.open", &json!({ "url": url })).is_err(),
                "{url}"
            );
        }
        assert!(parse("browser.open", &json!({ "url": "https://linear.app" })).is_ok());
    }

    #[test]
    fn every_core_method_is_a_command_forwarded_as_it_is() {
        let names: Vec<&str> = list()
            .iter()
            .filter(|c| c.source == Source::Core)
            .map(|c| c.name)
            .collect();
        assert_eq!(names.len(), core_client::METHODS.len());
        assert_eq!(
            parse(
                "task.comment",
                &json!({"project": "p", "id": "t", "text": "hi"})
            ),
            Ok(Invocation::Core {
                method: "task.comment".into(),
                params: json!({"project": "p", "id": "t", "text": "hi"})
            })
        );
    }

    #[test]
    fn arguments_are_checked_by_name_and_type() {
        assert!(
            parse("layout.use", &json!({}))
                .unwrap_err()
                .contains("needs `name`")
        );
        assert!(
            parse("layout.use", &json!({"name": 3}))
                .unwrap_err()
                .contains("must be string")
        );
        assert!(
            parse("layout.use", &json!({"name": "a", "nmae": "b"}))
                .unwrap_err()
                .contains("does not take `nmae`")
        );
        assert!(
            parse("task.get", &json!({"project": "p"}))
                .unwrap_err()
                .contains("needs `id`")
        );
        assert!(
            parse("no.such", &json!({}))
                .unwrap_err()
                .contains("no command")
        );
        assert_eq!(
            parse("zoom.in", &Value::Null),
            Ok(Invocation::App(AppCommand::ZoomIn))
        );
        assert!(
            parse(
                "settings.set",
                &json!({"path": "core.bin", "value": "/bin/sh"})
            )
            .unwrap_err()
            .contains("cannot be changed")
        );
        assert!(parse("settings.set", &json!({"path": "zoom", "value": 2})).is_ok());
    }

    #[test]
    fn generated_command_reference_is_current() {
        let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../docs/commands.md");
        let want = reference();
        if std::env::var_os("UPDATE_GENERATED").is_some() {
            std::fs::write(path, &want).unwrap();
        }
        let have = std::fs::read_to_string(path).unwrap_or_default();
        assert!(
            have == want,
            "docs/commands.md is stale: run `just generate`"
        );
    }
}
