# The mod API, as the first four mods settled it

Phase 9's plan says the API is frozen for others only after the sessions list,
the terminal pane, the board and the task page are comfortable to write. This is
what those four (and the status bar) use, what they needed that was not there at
the start, and what is still missing. `AGENTS.md` (written into every app folder)
is the guide; `dispatch.d.ts` is the typed surface.

## What a mod is

A folder with `main.js`, default-exporting a class extending `View` from
`gpui-kit` with `render(cx)` and optionally `init(props, cx)`. Elements and
styles come from `gpui-kit` and `gpui-base` (gpui-shell 0.9.1, QuickJS). Mods
import one module of ours, `dispatch`:

| Export | Kind | Used by |
| --- | --- | --- |
| `projects()`, `sessions({state})`, `terminals()`, `tasks({project,status,parent})`, `task(project, id)`, `runs({project,task})`, `claims()`, `list("docs"\|"channels"\|"memory")` | the core's lists, live, as the core's JSON | all four |
| `recent()` | the latest 200 events | task page (re-read mail when `message.sent` arrives) |
| `overseer()` | the Overseer's open conversation and lines, what waits on the person (`items`), `willing`, `leads`, this core's `machine`; kept by the feed (read after the snapshot and after events that may change it) | overseer |
| `Mark.new(id)` | a native element filling its parent that records where it is drawn, so `dispatch-app click <id>` clicks there through the window's own hit testing | overseer (and tests) |
| `core()` | where the app stands with its core: looking, starting, connected, missing (with where it looked and the install command), down | all, status bar |
| `args(mod)` | what `panel.show`/`task.open`/`terminal.open` asked the mod to show | task page, terminal pane, board presets |
| `theme()` | tokens by role, tones (`tone`/`ink`/`soft`/`line`), status word → tone, the type scale (`text`), `radius`, `space`, the fonts in use, `reduceMotion` | all |
| `runLog(run)` | a run's log, live: `run.log` read once, then `run.entry` notifications applied | run view |
| `settings()`, `px(points)` | the merged settings; a size at the person's zoom | all |
| `run(command, args)` | any command: the app's or any core method, checked at once, run after the call | all |
| `call(method, params)` | a core method, as a promise of its answer | task page (mail) |
| `Terminal.new(id, {terminal})` | a native element: a core-held terminal, attached, typed into, scrolled | terminal pane |

Mod state: on the view, and `localStorage` (granted, kept in `state/`) with keys
prefixed by the mod's name (the board keeps project, mode and filters there).

## What the four needed that was not there at the start

1. **A terminal element** (`Terminal.new`). A terminal cannot be drawn by a
   script at speed; it is a Rust element the module exports.
2. **Arguments** (`args`). The task page and the terminal pane are opened *with*
   something. This is the one piece of navigation state in the app core: the
   layout acts on it (which mod a stack shows), so it passes herdr's first
   question.
3. **Async calls** (`call`). Mail is not in the snapshot.
4. **Recent events** (`recent`). The task page needs to know mail arrived.
5. **`px()`**. Zoom applies to sizes only if mods route sizes through it.
6. **Theme status map**. Every mod coloured statuses the same way only once the
   theme carried the word → tone table.
7. **`dispatch-app tree <mod>`**, for tests and agents: what a mod drew, as text.

## What the Overseer needed (2026-11-12)

The Overseer panel is the shipped window's main panel. It needed `overseer()`
(the conversation and `overseer.attention`'s items are not in the snapshot,
so the model reads them beside it and applies `overseer.line`, `.changed`
and `.flagged` between reads), the app ringing and toasting on
`overseer.flagged` (it happens while no mod watches), and `Mark` with
`dispatch-app click`/`type` so a test drives it as a person does.

## The base look (2026-11-12)

The shipped window follows the old desktop's Overseer: a top bar (`topbar`)
over a card of three columns, Coming in (`comingin`), the conversation
(`overseer`) and Going out (`goingout`), with a task, a run, the board, the
sessions or a terminal opening in the middle. What it needed:

- **Themes as files.** `themes/<name>.json` (`tokens`, `text`, `radius`,
  `space`), shipped `dark` and `light`, the person's file laid over the
  shipped one key by key like `settings.json`, watched like every other file.
  The `theme` setting picks one; a layout may still name its own. Every
  shipped mod reads colours, sizes and fonts from `theme()`; none names a hex
  colour or a font.
- **Fonts that ship.** Geist and Geist Mono (OFL) are registered at start;
  `theme().fonts` and `settings().font` give the fonts in use, the system's
  when one is missing. gpui-base's own theme (text boxes' text, caret,
  selection) is set from the tokens.
- **Card nodes** in layouts (`"card": true`): inset, rounded, no dividers.
- **The run view** (`run`, phase 9 step 14): `runLog`, `run.open`, and
  `session.open` opening a run's session in it when the layout has it.
  `list(...)` with `with_follow_mode("tail")` keeps it at the end unless the
  person scrolls up; because `list` draws rows lazily, the list also carries
  its rows as words in `accessibility_label`, which is what `dispatch-app
  tree` and tests read.
- **The core's run methods.** `run.diff` draws the changes and
  `run.message` the box that talks to the agent (dispatch-core `48ef769`);
  a call that fails says why in the view.

### Restyle it

Copy nothing: write `themes/dark.json` in the app folder with only the keys
you change, `{"tokens": {"accent": "#ff6600"}}`, and save; the window
follows. `settings.set {"path": "theme", "value": "light"}` switches themes,
and a theme of your own (`{"base": "dark", ...}` in `themes/dusk.json`)
is picked by name. `AGENTS.md` has the whole guide.

## Still missing (found while writing them)

- **A mod's own name.** `args("task")` hard-codes it; a copy named `task-mine`
  must change it. gpui-shell does not tell a host function which view called.
- **Per-mod refresh.** Every model change refreshes every mod. gpui-shell keeps
  `current_view()` private, so the host cannot tell which mod read what. An
  upstream ask (with the reload-error accessor the decision already listed).
- **Shared helpers, as a module.** gpui-shell resolves a mod's imports only
  inside its own folder and host modules are Rust functions, so a JS
  `dispatch/ui` module is not possible yet. The app ships one file,
  `lib/ui.js`, and copies it beside every shipped mod as `ui.js`
  (`crates/app-core/build.rs`). A host module that can carry JS source
  would let mods share it by name.
- **Markdown.** The task page and the run view split text into paragraphs,
  headings and fenced code themselves; gpui-shell draws no Markdown.
- **A virtual list** for long boards (gpui-shell has `uniform_list`; not used yet).
- **Clicking an element a mod did not mark.** `dispatch-app click` reaches
  only elements holding a `Mark`; GPUI keeps element bounds private outside
  its test support, so the mod opts in. `dispatch-app type` types into
  whatever has the keyboard, so a box is clicked first.
- **Scrolling a plain list to its end.** The conversation shows its end by
  anchoring lines to the bottom (older ones clip) and offers "Earlier lines"
  to scroll from the top; gpui-shell scrolls from code only virtual lists,
  whose rows here vary in height.

## The planning view (2026-11-12)

My week, Allocation, Projects, the Timeline and the Graph (`week`,
`allocation`, `projects`, `timeline`, `graph`) are mods over the core's
`planning.*` methods (dispatch-core `b323db8`). They needed nothing new
from `dispatch`:

- **Reads are `call`s.** Planning answers are not in the snapshot; each mod
  calls its method from a `cx.spawn` and reads again when a `task.*`,
  `project.*` or `planning.*` event arrives in `recent()`, keeping the last
  answer on screen meanwhile.
- **Edges are paths.** The graph draws its edges with gpui-kit's
  `PathBuilder` and `window.paint_path` (one path per edge kind; parent
  edges dashed with `dash_array`), cards as absolutely placed elements over
  them, in a canvas that scrolls both ways.
- **A layout and keys.** `layouts/planning.json` gives the five the whole
  window; `g w`, `g a`, `g p`, `g l`, `g d` show each with `panel.show`.

## The Graph as the old chart (2026-11-14)

The Graph was redrawn as the old desktop's (0.56) dependency chart: levels
(Initiatives, Projects, Milestones, Issues) with drill-down, cards with a
progress bar and counted waits, a dotted stage panned by dragging and zoomed
by the wheel, a pinch or the + − and fit buttons, Find, highlight chips,
Display and a side panel. It is three files beside `main.js` (`model.js`,
`layout.js`, `draw.js`; a mod imports files in its own folder) and needed one
thing from `dispatch`:

- **`markBounds(id)`**: where a `Mark` was last drawn, `{x, y, width,
  height}` in window pixels, or null before its first paint. A mod that
  pans and zooms its own canvas fits the chart to the stage's real size; the
  mod re-reads it on a timer to follow a resized window. gpui-kit's mouse
  events (`on_mouse_down`/`move`/`up`, `on_scroll_wheel`, `on_pinch`) and
  `window.paint_path` did the rest.

Still missing, felt again: **shared helpers**. The five repeat the same view
tabs (`nav`), date words and standing tones, about sixty lines each.

## The sidebar shell and changing the app (2026-11-12)

The shipped window now follows Dispatch 0.56: a sidebar (`sidebar`) beside a
header (`topbar`) over the middle, which opens on the Overseer between
Coming in and Going out; Threads (`threads`), Docs (`docs`) and Settings
(`settings`) are new mods. Themes carry 0.56's warm charcoal and paper
palettes, its purple accent and its amber signal. What they needed:

- **`app()`**: the app folder (`home`), the layout in use, every mod on
  screen (`shown`, so the sidebar lights the view shown and the header
  names it) and the person at the window.
- **Layout nodes `with` and `plain`.** `"with": "overseer"` draws Coming in
  and Going out only while the Overseer is shown, so any other view takes
  the whole middle; `"plain": true` lays the three out without dividers.
  `panel.show` of a mod the layout places as a plain node (the sidebar's
  Needs you and Landing) shows it in the first stack, as before.
- **Icons.** The window had no asset source, so `svg()` drew nothing. It
  now reads a path from the app folder, then from `shipped/lib/`, where the
  shipped icons are (`lib/icons/`); `icon()` in `ui.js` draws one.
- **`app.customize`**: the one way the app runs a program. It starts the
  person's coding agent (`claude` or `codex`, never a program a mod names;
  `DISPATCH_APP_AGENT_BIN` stands in for tests) in a core-held terminal
  whose folder is the app folder, with the person's words, and shows that
  terminal. The Overseer itself cannot do this: the core refuses it every
  file edit (`overseer/look.rs`) and its runs work in a project's worktree,
  so the edit goes to the agent the person already uses, in the folder
  `AGENTS.md` describes, and the window reloads what it saves.
- **The mode picker** is the core's grants: Auto grants the everyday
  Overseer actions for an hour (`overseer.grant`), Default withdraws them
  (`overseer.revoke`). The core has no other Overseer mode.

Still missing: a read mark for the Overseer's flags (Coming in keeps one in
`localStorage`), notes ("Noted" in 0.56), a way for a mod to move the
keyboard into a text box (so `cmd-k` cannot focus the header's search), and
underlined text.
