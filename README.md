# dispatch-app

Dispatch's window: a native app (GPUI) that is one client of the Dispatch core,
and whose every panel is a **mod**, a small JavaScript file in the person's app
folder. The app's own core is the five things phase 9 names: the model it gets
from the core, layout files, commands, keys and the mod API.

- `crates/core-client`: the core's API, generated from `schema/dispatch.openrpc.json`.
- `crates/model`: the app's copy of the core's state and the feed that keeps it
  in step; finding, starting or offering to install a core.
- `crates/app-core`: layouts, themes, commands, keys, settings and the app
  folder with its shipped files, all without drawing.
- `crates/dispatch-app`: the window, the mod host, the terminal element and the
  `dispatch-app` command line.
- `defaults/`: what ships into the app folder: the guide (`AGENTS.md`), keys,
  settings, layouts, themes (`dark`, `light`), fonts (Geist and Geist Mono,
  OFL), the mods' shared `lib/` (`ui.js` and `icons/`) and the mods (sidebar,
  topbar, comingin, overseer, goingout, run, task, board, sessions, terminal,
  threads, docs, settings, statusbar, and the planning view: week,
  allocation, projects, timeline, graph). The default layout puts the
  sidebar on the left and opens on the Overseer between what is coming in
  and what is going out.
- `docs/commands.md` (generated), `docs/mod-api.md`, `docs/core-changes.md`.
- `spikes/`: the phase 8 spike, kept as built.

## Change it with an agent

The window is files in the app folder (`$DISPATCH_APP_HOME`, else
`~/.config/dispatch-app`): each panel a small JavaScript file under `mods/`,
each theme a JSON file under `themes/`, the arrangement under `layouts/`, and
`AGENTS.md` there explaining all of it to whoever edits. So a person can ask
Claude or Codex to change anything, and the window reloads as the agent
saves. The first start's welcome (Settings › Customize this app shows it
again) offers examples; sending one runs `app.customize`, which starts the
person's coding agent in a core-held terminal whose folder is the app
folder. An agent checks its work with `dispatch-app check <mod>`,
`dispatch-app status` and `dispatch-app shot out.png`.

## Run it

Never against `~/.dispatch` or `~/.config` while developing:

```sh
cargo build -p dispatch-app
tools/dev.sh             # the window, with a core and app folder under /tmp
tools/seed.py            # something to look at
tools/dev.sh status      # any dispatch-app command, against that window
```

## Check it

```sh
just check               # fmt, clippy (pedantic, -D warnings), the tests
just check-window        # the tests that open the window (macOS, logged in)
```

Tests that need a core read `DISPATCH_CORE_BIN` (the justfile points it at
`~/Sites/dispatch-core/target/debug/dispatch-core`); each runs its own core
under `/tmp` with its own `DISPATCH_SESSION` and stops it after.

License: FSL-1.1-ALv2.
