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
  OFL) and the mods (topbar, comingin, overseer, goingout, run, task, board,
  sessions, terminal, statusbar, and the planning view: week, allocation,
  projects, timeline, graph). The default layout opens on the Overseer
  between what is coming in and what is going out.
- `docs/commands.md` (generated), `docs/mod-api.md`, `docs/core-changes.md`.
- `spikes/`: the phase 8 spike, kept as built.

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
