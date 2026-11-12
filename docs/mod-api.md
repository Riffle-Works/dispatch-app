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
| `core()` | where the app stands with its core: looking, starting, connected, missing (with where it looked and the install command), down | all, status bar |
| `args(mod)` | what `panel.show`/`task.open`/`terminal.open` asked the mod to show | task page, terminal pane, board presets |
| `theme()` | tokens by role, tones (`tone`/`ink`/`soft`/`line`), status word → tone | all |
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

## Still missing (found while writing them)

- **A mod's own name.** `args("task")` hard-codes it; a copy named `task-mine`
  must change it. gpui-shell does not tell a host function which view called.
- **Per-mod refresh.** Every model change refreshes every mod. gpui-shell keeps
  `current_view()` private, so the host cannot tell which mod read what. An
  upstream ask (with the reload-error accessor the decision already listed).
- **Shared helpers.** Each mod repeats its chip, tone and empty-state code;
  mods cannot import each other. Fine at four mods; worth a `dispatch/ui`
  helper module before twenty.
- **Markdown.** The task page shows a body as plain text.
- **A virtual list** for long boards (gpui-shell has `uniform_list`; not used yet).
- **Driving clicks and typing in a mod's inputs** from `dispatch-app`. Tests use
  the same commands a click runs, and `key` for keys; a click on a specific
  element is not reachable from outside.
