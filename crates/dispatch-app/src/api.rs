//! The `dispatch` module: the only API mods import from the app.
//!
//! Mods read the model through functions, not pushed props: when the model
//! changes the app refreshes the mods and each reads what it needs again. A
//! mod changes things only through commands (`run`, the same ones keys and the
//! command line use) or by calling the core (`call`). Keeping this one module
//! the whole surface is what lets the script engine change under it later.

use std::cell::RefCell;
use std::rc::Rc;

use gpui::{App, AppContext as _, IntoElement as _, ParentElement as _, Styled as _};
use gpui_shell::{HostError, HostModule, HostValue};
use serde_json::{Map, Value, json};

use app_core::commands::{self, Invocation};
use model::FeedHandle;

/// What `import { … } from "dispatch"` offers. Written into the app folder as
/// `dispatch.d.ts`; gpui-shell refuses to start if a name here and a function
/// registered below disagree.
pub const DECLARATIONS: &str = r#"/** Any JSON value, as the core sends it. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Obj = { [key: string]: Json };

/** A registered project. */
export interface Project { id: string; name: string; path: string; addedAtMs: number; [key: string]: Json }
/** Anything doing work on this machine, or a teammate's session in a shared
 * project (`remote: true`, with its `machine` and `device`; it has no terminal
 * and only its own core can act on it). `state` is one of the core's words
 * (working, blocked, done, idle, error, stalled, ended) or null; tolerate others. */
export interface Session {
  id: string; address: string; kind: string; client: string | null; label: string | null;
  terminal: string | null; cwd: string | null; state: string | null; waitingOn: string | null;
  status: Obj | null; startedAtMs: number; endedAtMs: number | null;
  /** A teammate's session: whose it is, by their name on the team's signed device list. */
  who?: string; [key: string]: Json;
}
/** A terminal the core holds. */
export interface Terminal { id: string; name: string | null; argv: string[]; cwd: string; state: string; status: Obj | null; [key: string]: Json }
/** A task: its fields by name (title, status, priority, …), each field's rev, and its records. */
export interface Task { project: string; id: string; fields: Obj; revs: { [field: string]: number }; records: Obj[]; pending: boolean }
/** A run of an agent on a task. */
export interface Run { id: string; project: string; task: string; agent: string; state: string; costUsd: number; turns: number; [key: string]: Json }
/** A line of the Overseer conversation. `role` is `user` (the person), `assistant`
 * (the Overseer), `report` (a flag: something the core reported, in fixed words)
 * or `notice` (what came of an action or answer); tolerate others. */
export interface OverseerLine { n: number; role: string; text: string; delivered: boolean; atMs: number; [key: string]: Json }
/** Something waiting on the person. `kind` is gate, question, review, failed or
 * departure; `todo` says what to do; each of `choices` answers it with
 * `overseer.answer {item, choice}` (a question's `reply` takes a `body`). */
export interface NeedsYou {
  item: string; kind: string; project: string | null; task: string | null; run: string | null;
  gateType: string | null; todo: string; choices: string[]; method: string; atMs: number; [key: string]: Json;
}
/** The Overseer as its person sees it. `conversation` is the open one (the latest
 * not ended; `state` idle, thinking or ended) or null; `items` is what waits on
 * the person; `willing` whether the Overseer is on; `leads` who leads each
 * project (`lead.core` is a machine id; `machine` is this core's). */
export interface Overseer {
  conversation: Obj | null; lines: OverseerLine[]; items: NeedsYou[];
  willing: boolean | null; leads: Obj[]; machine: string | null;
}
/** Where the app stands with its core: state is looking, starting, connected, missing or down.
 * `mail` changes whenever mail moves (a message sent or delivered, a delivery read or failed):
 * read the inbox again when it does. */
export interface Core { state: string; seq: number; mail?: number; [key: string]: Json }
/** The theme: colours by role (tokens), each tone's colours, the tone of
 * every status word, the type scale in points (`small`, `body`, `title`,
 * `heading`), radii (`control`, `panel`), the spacing grid, the fonts in use,
 * and whether to keep still. `appearance` is `dark` or `light`. */
export interface Theme {
  name: string;
  appearance: string;
  tokens: { [name: string]: string };
  tones: { [tone: string]: { tone: string; ink: string; soft: string; line: string } };
  status: { [word: string]: string };
  text: { small: number; body: number; title: number; heading: number; [name: string]: number };
  radius: { control: number; panel: number; [name: string]: number };
  space: number;
  fonts: { ui: string; mono: string };
  reduceMotion: boolean;
}

/** Registered projects. */
export function projects(): Project[];
/** Sessions, optionally only those in one state. */
export function sessions(filter?: { state?: string }): Session[];
/** Terminals the core holds. */
export function terminals(): Terminal[];
/** Tasks, optionally of one project, status or parent. */
export function tasks(filter?: { project?: string; status?: string; parent?: string }): Task[];
/** One task with its records, or null. */
export function task(project: string, id: string): Task | null;
/** Runs, optionally of one project or task. */
export function runs(filter?: { project?: string; task?: string }): Run[];
/** Claims: which holder is working on which task. */
export function claims(): Obj[];
/** Docs, channels and memory, as the snapshot lists them. */
export function list(name: "docs" | "channels" | "memory"): Obj[];
/** The latest events, oldest first, whatever their type. */
export function recent(): Obj[];
/** The Overseer: its open conversation, what waits on the person, who leads. */
export function overseer(): Overseer;
/** Where the app stands with its core. */
export function core(): Core;
/** The app itself: `home` is the app folder (where `mods/`, `themes/` and
 * `AGENTS.md` are), `layout` the layout in use, `shown` every mod on screen
 * now (a sidebar marks the view it shows), `person` who is at the window
 * (their login name, or empty). `area` is `work`, or `customize` while the
 * Customize area is shown (`app.area`), and `workLayout` the layout work
 * goes back to. */
export function app(): { home: string; layout: string; shown: string[]; person: string; area: string; workLayout: string };
/** One mod, theme or layout of the app folder. `origin` is `personal` (yours)
 * or `shipped`; `overrides` says yours is laid over a shipped one of the same
 * name; `error` is why it does not load (from the mod host, or the
 * `.error` file beside it), else null; `path` is relative to the app folder. */
export interface AppFile { name: string; origin: string; overrides: boolean; path: string; error: string | null; [key: string]: Json }
/** What the app folder holds, for the Customize area: every mod (with
 * `loaded`, `loads` and `check`, the last `dispatch-app check` of it), layout
 * (with its `about` and `root`), theme (with `appearance` and a `swatch` of
 * its colours), and the keys (`bindings`) and settings, each with `mine`
 * (you have the file) and `error`. Read again whenever the folder changes. */
export function files(): {
  home: string; mods: AppFile[]; layouts: AppFile[]; themes: AppFile[];
  keys: { mine: boolean; error: string | null; bindings: { keys: string; command: string; args: Json }[] };
  settings: { mine: boolean; error: string | null };
} | null;
/** What changed in the app folder while the window is open, newest first:
 * each change to one mod, theme, layout, `keys.json` or `settings.json`,
 * numbered (`n`), with its `files` (`{path, how}`: added, changed, removed),
 * `by` (set when the app made it: an undo, "Back to shipped"), whether it
 * is `undoable` or `undone` (`app.undo {change: n}`), and `status`:
 * `{state, error}`, state `loaded`, `failed`, `saved` (not on screen, so not
 * loaded) or `gone`. */
export function changes(): { n: number; atMs: number; kind: string; name: string; files: { path: string; how: string }[]; by: string | null; undone: boolean; undoable: boolean; status: { state: string; error: string | null } }[];
/** A run's log, live: `entries` (each `{n, kind, text, phase, atMs}`; kinds
 * `system`, `assistant`, `tool`, `result`, `approval`, `usage`, `error`,
 * `review`, `verify`, `merge`), or null until it has been read. Asking
 * follows the run: new entries arrive as the core writes them. */
export function runLog(run: string): { run: string; entries: Obj[] | null };
/** The mod hub, as the Hub panel shows it: \`list\` (each entry with
 * \`installed\`, the commit installed here, or null; null until
 * \`hub.refresh\` has read it), \`preview\` (\`{entry, files, place}\` after
 * \`hub.preview\`), \`busy\`, \`error\` and \`done\` (words for the last step). */
export function hub(): { list?: Obj[] | null; preview?: Obj | null; busy?: string | null; error?: string | null; done?: string | null };
/** Updating the app: \`current\` (this version), \`enabled\` (false when the
 * window was built from source), \`latest\` (\`{version, tag, dmg, page}\`
 * when a newer Dispatch is out, else null), \`busy\` (words for the step
 * under way), \`error\`, \`checkedAtMs\`, and \`note\`: what happens to
 * running agents. \`update.check\` looks again; \`update.install\` installs
 * \`latest\` and reopens the window. */
export function update(): { current: string; enabled: boolean; latest: { version: string; tag: string; dmg: string; page: string | null } | null; busy: string | null; error: string | null; checkedAtMs: number | null; note: string };
/** What a mod was asked to show, by `panel.show` or a command such as `task.open`. */
export function args(mod: string): Obj;
/** The theme in force: colours by role, tones, the status map, the type
 * scale (`text`), `radius`, `space`, the fonts in use and `reduceMotion`. */
export function theme(): Theme;
/** The person's settings, merged over the shipped ones. */
export function settings(): Obj;
/** A size in points at the person's zoom. Use it for every size you draw. */
export function px(points: number): number;
/** Runs a command by name: the app's own or any core method (`dispatch-app commands`).
 * Throws when the name or the arguments are wrong; runs after the current call returns. */
export function run(command: string, args?: Obj): null;
/** Calls a core method and resolves with its answer; rejects with the core's error. */
export function call(method: string, params?: Obj): Promise<Json>;
/** A terminal the core holds, attached and typed into. `terminal` is its id;
 * null shows nothing. The element fills its place. */
export const Terminal: { new: (id: string, props: { terminal: string | null }) => import("gpui-kit").NativeElement };
/** Marks the element it is placed in (filling it, drawing nothing) so that
 * `dispatch-app click <id>` clicks the middle of that element, as a person would. */
export const Mark: { new: (id: string, props?: Obj) => import("gpui-kit").NativeElement };
/** Where the `Mark` with this id was last drawn, in window pixels, or null
 * before it has been: what a mod that pans and zooms its own canvas fits to. */
export function markBounds(id: string): { x: number; y: number; width: number; height: number } | null;
"#;

/// The JSON mods read, rebuilt by the window whenever something they may read changes.
#[derive(Debug, Default)]
pub struct Published {
    /// The app itself: its folder, the layout, the mods shown, the person.
    pub app: Value,
    pub lists: Map<String, Value>,
    pub recent: Vec<Value>,
    pub overseer: Value,
    /// The logs of runs mods follow, by run id.
    pub run_logs: Map<String, Value>,
    /// The Hub panel's state: the list, a preview, what is under way.
    pub hub: Value,
    /// What the app folder holds, for Customize.
    pub files: Value,
    /// What changed in it while the window is open.
    pub changes: Value,
    /// Whether a newer Dispatch is out, and installing it.
    pub update: Value,
    pub core: Value,
    pub args: Map<String, Value>,
    pub theme: Value,
    pub settings: Value,
    pub zoom: f64,
}

/// A command a mod ran, waiting for the window to run it.
#[derive(Debug, Clone)]
pub struct Queued {
    pub invocation: Invocation,
}

/// Runs the queued commands, from outside any script call.
pub type Drain = Rc<dyn Fn(&mut App)>;

/// What the module's functions share with the window.
#[derive(Default)]
pub struct Shared {
    pub published: RefCell<Published>,
    pub queue: RefCell<Vec<Queued>>,
    pub feed: RefCell<Option<FeedHandle>>,
    /// Set once the window exists.
    pub drain: RefCell<Option<Drain>>,
    /// The terminals mods have drawn, by the id the mod gave the element.
    pub terminals:
        RefCell<std::collections::BTreeMap<String, gpui::Entity<crate::terminal::TerminalView>>>,
    /// Where each `Mark` was last drawn, in window coordinates, for `dispatch-app click`.
    pub marks: RefCell<std::collections::BTreeMap<String, gpui::Bounds<gpui::Pixels>>>,
}

impl std::fmt::Debug for Shared {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Shared").finish_non_exhaustive()
    }
}

/// JSON to the value a script receives.
pub fn to_host(v: &Value) -> HostValue {
    match v {
        Value::Null => HostValue::Null,
        Value::Bool(b) => HostValue::Bool(*b),
        Value::Number(n) => HostValue::Number(n.as_f64().unwrap_or(0.0)),
        Value::String(s) => HostValue::Str(s.clone()),
        Value::Array(a) => HostValue::Array(a.iter().map(to_host).collect()),
        Value::Object(o) => {
            HostValue::Object(o.iter().map(|(k, v)| (k.clone(), to_host(v))).collect())
        }
    }
}

/// A script's value as JSON. Whole numbers stay integers, so the core reads them as such.
pub fn from_host(v: &HostValue) -> Value {
    match v {
        HostValue::Null => Value::Null,
        HostValue::Bool(b) => Value::Bool(*b),
        HostValue::Number(n) => {
            if n.fract() == 0.0 && n.abs() < 9.0e15 {
                // Exact: a whole number this small converts without loss.
                format!("{n:.0}")
                    .parse::<i64>()
                    .map_or_else(|_| json!(n), |i| json!(i))
            } else {
                json!(n)
            }
        }
        HostValue::Str(s) => Value::String(s.clone()),
        HostValue::Array(a) => Value::Array(a.iter().map(from_host).collect()),
        HostValue::Object(o) => {
            Value::Object(o.iter().map(|(k, v)| (k.clone(), from_host(v))).collect())
        }
    }
}

/// The string field `key` of argument `index`, if it was given.
fn filter_field(args: &gpui_shell::HostArguments, index: usize, key: &str) -> Option<String> {
    args.get(index)
        .and_then(|f| f.get(key))
        .and_then(HostValue::as_str)
        .map(str::to_owned)
}

/// The elements of one list whose `fields` match, field by JSON pointer.
fn select(shared: &Shared, list: &str, want: &[(&str, Option<String>)]) -> HostValue {
    let p = shared.published.borrow();
    let items = p
        .lists
        .get(list)
        .and_then(Value::as_array)
        .map_or(&[][..], Vec::as_slice);
    HostValue::Array(
        items
            .iter()
            .filter(|x| {
                want.iter().all(|(ptr, w)| {
                    w.as_deref()
                        .is_none_or(|w| x.pointer(ptr).and_then(Value::as_str) == Some(w))
                })
            })
            .map(to_host)
            .collect(),
    )
}

/// Builds the module over `shared`.
pub fn module(shared: &Rc<Shared>) -> HostModule {
    let m = HostModule::new("dispatch").declarations(DECLARATIONS);
    let m = reads(m, shared);
    let m = app_reads(m, shared);
    writes(m, shared)
}

/// The core's lists, filtered.
fn reads(m: HostModule, shared: &Rc<Shared>) -> HostModule {
    let s = shared.clone();
    let m = m.function("projects", move |_| Ok(select(&s, "projects", &[])));
    let s = shared.clone();
    // This machine's sessions, then teammates' (each marked `remote: true`
    // by the model, never by what a teammate sent).
    let m = m.function("sessions", move |a| {
        let want = [("/state", filter_field(a, 0, "state"))];
        let mut all = select(&s, "sessions", &want);
        if let (HostValue::Array(mine), HostValue::Array(theirs)) =
            (&mut all, select(&s, model::teammates::LIST, &want))
        {
            mine.extend(theirs);
        }
        Ok(all)
    });
    let s = shared.clone();
    let m = m.function("terminals", move |_| Ok(select(&s, "terminals", &[])));
    let s = shared.clone();
    let m = m.function("tasks", move |a| {
        Ok(select(
            &s,
            "tasks",
            &[
                ("/project", filter_field(a, 0, "project")),
                ("/fields/status", filter_field(a, 0, "status")),
                ("/fields/parent", filter_field(a, 0, "parent")),
            ],
        ))
    });
    let s = shared.clone();
    let m = m.function("task", move |a| {
        let (project, id) = (a.string(0)?.to_owned(), a.string(1)?.to_owned());
        let found = select(
            &s,
            "tasks",
            &[("/project", Some(project)), ("/id", Some(id))],
        );
        Ok(found
            .as_array()
            .and_then(|x| x.first().cloned())
            .unwrap_or(HostValue::Null))
    });
    let s = shared.clone();
    let m = m.function("runs", move |a| {
        Ok(select(
            &s,
            "runs",
            &[
                ("/project", filter_field(a, 0, "project")),
                ("/task", filter_field(a, 0, "task")),
            ],
        ))
    });
    let s = shared.clone();
    let m = m.function("claims", move |_| Ok(select(&s, "claims", &[])));
    let s = shared.clone();

    m.function("list", move |a| {
        let name = a.string(0)?;
        if !["docs", "channels", "memory"].contains(&name) {
            return Err(HostError::new(format!(
                "list: no list `{name}` (docs, channels or memory)"
            )));
        }
        Ok(select(&s, name, &[]))
    })
}

/// What the app itself knows: the core's state, args, theme, settings.
fn app_reads(m: HostModule, shared: &Rc<Shared>) -> HostModule {
    let s = shared.clone();
    let m = m.function("recent", move |_| {
        Ok(HostValue::Array(
            s.published.borrow().recent.iter().map(to_host).collect(),
        ))
    });
    let s = shared.clone();
    let m = m.function("overseer", move |_| {
        Ok(to_host(&s.published.borrow().overseer))
    });
    let s = shared.clone();
    // A run's log: its entries so far, then each new one as the core sends
    // it. The first ask follows the run; until its log is read, `entries`
    // is null.
    let m = m.function("runLog", move |a| {
        let run = a.string(0)?.to_owned();
        let entries = s.published.borrow().run_logs.get(&run).cloned();
        if entries.is_none()
            && let Some(feed) = s.feed.borrow().as_ref()
        {
            feed.follow_run(&run);
        }
        Ok(to_host(&json!({ "run": run, "entries": entries })))
    });
    let s = shared.clone();
    let m = m.function("hub", move |_| Ok(to_host(&s.published.borrow().hub)));
    let s = shared.clone();
    let m = m.function("files", move |_| Ok(to_host(&s.published.borrow().files)));
    let s = shared.clone();
    let m = m.function("changes", move |_| {
        let p = s.published.borrow();
        Ok(if p.changes.is_array() {
            to_host(&p.changes)
        } else {
            HostValue::Array(vec![])
        })
    });
    let s = shared.clone();
    let m = m.function("update", move |_| Ok(to_host(&s.published.borrow().update)));
    let s = shared.clone();
    let m = m.function("core", move |_| Ok(to_host(&s.published.borrow().core)));
    let s = shared.clone();
    let m = m.function("app", move |_| Ok(to_host(&s.published.borrow().app)));
    let s = shared.clone();
    let m = m.function("args", move |a| {
        let name = a.string(0)?;
        Ok(s.published
            .borrow()
            .args
            .get(name)
            .map_or_else(|| HostValue::Object(vec![]), to_host))
    });
    let s = shared.clone();
    let m = m.function("theme", move |_| Ok(to_host(&s.published.borrow().theme)));
    let s = shared.clone();
    let m = m.function("settings", move |_| {
        Ok(to_host(&s.published.borrow().settings))
    });
    let s = shared.clone();

    m.function("px", move |a| {
        Ok(HostValue::Number(a.number(0)? * s.published.borrow().zoom))
    })
}

/// Commands and calls to the core.
fn writes(m: HostModule, shared: &Rc<Shared>) -> HostModule {
    let s = shared.clone();
    let m = m.function("run", move |a| {
        let name = a.string(0)?;
        let args = a.get(1).map_or(Value::Null, from_host);
        let invocation = commands::parse(name, &args).map_err(HostError::new)?;
        s.queue.borrow_mut().push(Queued { invocation });
        if let Some(drain) = s.drain.borrow().clone() {
            gpui_shell::with_current_app(|cx| cx.defer(move |cx| drain(cx)));
        }
        Ok(HostValue::Null)
    });
    let s = shared.clone();
    let m = m.component("Terminal", move |args, window, cx| {
        let id = args.id().to_owned();
        let terminal = args
            .props()
            .get("terminal")
            .and_then(HostValue::as_str)
            .map(str::to_owned);
        let (family, size, colors) = {
            let p = s.published.borrow();
            let tok = |name: &str, fallback: gpui::Hsla| {
                p.theme
                    .pointer(&format!("/tokens/{name}"))
                    .and_then(Value::as_str)
                    .map_or(fallback, crate::frame::color)
            };
            let d = crate::terminal::Colors::default();
            let colors = crate::terminal::Colors {
                bg: tok("terminalBg", d.bg),
                fg: tok("terminalFg", d.fg),
                cursor: tok("terminalCursor", d.cursor),
                banner: tok("raised", d.banner),
                banner_text: tok("textSoft", d.banner_text),
            };
            let family = p
                .settings
                .pointer("/font/mono")
                .and_then(Value::as_str)
                .unwrap_or("Menlo")
                .to_owned();
            let size = p
                .settings
                .pointer("/font/size")
                .and_then(Value::as_f64)
                .unwrap_or(13.0)
                * p.zoom;
            (family, size, colors)
        };
        let existing = s.terminals.borrow().get(&id).cloned();
        let view = existing.unwrap_or_else(|| {
            let font_size: f32 = serde_json::from_value(json!(size)).unwrap_or(13.0);
            let v = cx.new(|cx| crate::terminal::TerminalView::new(&family, font_size, window, cx));
            s.terminals.borrow_mut().insert(id.clone(), v.clone());
            v
        });
        view.update(cx, |v, cx| {
            v.set_colors(colors, cx);
            v.show(terminal, cx);
        });
        gpui::div().size_full().child(view).into_any_element()
    });
    let m = mark(m, shared);
    let s = shared.clone();
    m.async_function("call", move |a| {
        let method = a.string(0)?.to_owned();
        let params = a.get(1).map_or_else(|| json!({}), from_host);
        let feed = s.feed.borrow().clone();
        let client = feed.as_ref().and_then(FeedHandle::client);
        Ok(async move {
            let client = client.ok_or_else(|| HostError::new("no core is connected"))?;
            let answer = client
                .call(&method, &params)
                .map(|v| to_host(&v))
                .map_err(|e| HostError::new(e.to_string()));
            if method.starts_with("overseer.")
                && let Some(feed) = feed
            {
                feed.reread_overseer();
            }
            answer
        })
    })
}

/// `Mark`: fills the element it is placed in, draws nothing, and records
/// where that element is each time it is drawn, so `dispatch-app click`
/// reaches a mod's button the way a pointer does.
fn mark(m: HostModule, shared: &Rc<Shared>) -> HostModule {
    let s = shared.clone();
    let m = m.function("markBounds", move |a| Ok(mark_bounds(&s, a.string(0)?)));
    let s = shared.clone();
    m.component("Mark", move |args, _window, _cx| {
        let id = args.id().to_owned();
        let s = s.clone();
        gpui::div()
            .absolute()
            .top_0()
            .left_0()
            .size_full()
            .child(
                gpui::canvas(
                    move |bounds, _, _| {
                        s.marks.borrow_mut().insert(id.clone(), bounds);
                    },
                    |_, (), _, _| {},
                )
                .size_full(),
            )
            .into_any_element()
    })
}

/// Where a `Mark` was last drawn, as `{x, y, width, height}` in window
/// pixels, or null before it has been drawn.
fn mark_bounds(shared: &Shared, id: &str) -> HostValue {
    shared.marks.borrow().get(id).map_or(HostValue::Null, |b| {
        to_host(&json!({
            "x": f32::from(b.origin.x),
            "y": f32::from(b.origin.y),
            "width": f32::from(b.size.width),
            "height": f32::from(b.size.height),
        }))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_mark_answers_where_it_was_last_drawn_and_null_before() {
        let shared = Shared::default();
        assert_eq!(from_host(&mark_bounds(&shared, "stage")), Value::Null);
        shared.marks.borrow_mut().insert(
            "stage".to_owned(),
            gpui::Bounds::new(
                gpui::point(gpui::px(10.0), gpui::px(20.0)),
                gpui::size(gpui::px(300.0), gpui::px(200.0)),
            ),
        );
        assert_eq!(
            from_host(&mark_bounds(&shared, "stage")),
            json!({"x": 10, "y": 20, "width": 300, "height": 200})
        );
    }
}
