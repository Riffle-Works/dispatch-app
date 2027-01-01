# web/: Dispatch's window

Tauri v2 + React + shadcn (Base UI), a client of the core like the GPUI
window it replaces (`crates/dispatch-app`, kept until every panel is ported).
How to port a panel: [`PORTING.md`](PORTING.md). Why the switch:
[`docs/tauri-spike.md`](../docs/tauri-spike.md).

## Layout

| Path | What |
| --- | --- |
| `src-tauri/src/main.rs` | Start-up: the menu, the window (hidden until its first view with data is laid out), the commands. |
| `src-tauri/src/feed.rs` | The core: `model::follow` finds or starts it; `model::Mirror` keeps its state; the lists go to the page once, then each event's edits to them (`model::page`), as `core://lists`, `core://overseer`, `core://event`. `call` refuses methods not in the schema. |
| `src-tauri/src/panels.rs` | Panels kept as files in the app folder (`panels/<name>/panel.tsx`), listed, served and watched. |
| `src-tauri/src/settings.rs` | `settings.json` through `app-core`, plus `appearance`. |
| `src-tauri/src/terminals.rs` | A terminal's output on a connection of its own (`terminal://output`). |
| `src-tauri/src/updates.rs` | The 1.0.2 updater (`crates/dispatch-app/src/update.rs`, compiled as is). |
| `src/core/` | The page's store (`useTasks`, `useList`, `call`...) and `methods.gen.ts` (every core method typed, `pnpm gen:types`). |
| `src/shell/` | The frame: sidebar, side columns, panel registry, ⌘K palette, theme, panel files, benches. |
| `src/panels/<name>/` | One folder per panel: `meta.ts` + `Panel.tsx`. Found automatically. |
| `src/ui/` | The shadcn kit and `ui/ai` components (from the old desktop app). |
| `scripts/` | `seed.py` (scratch core data), `shot.sh` (screenshots), `measure.py` (start, idle CPU, memory), `columns.mjs` (do every list's columns line up), `update-test.sh` (1.0.x updating into a new build). |

## Run it

```sh
export DISPATCH_CORE_HOME=/private/tmp/dwx/core DISPATCH_SESSION=spike \
  DISPATCH_CORE_BIN=~/Applications/Dispatch.app/Contents/MacOS/dispatch-core
scripts/seed.py --perf 1000 --overseer   # a scratch core, never your real one
pnpm install
pnpm tauri dev
```

Launch options: `DISPATCH_VIEW=<panel>`, `DISPATCH_THEME=light|dark`,
`DISPATCH_BOARD=<project>:<list|columns>`, `DISPATCH_TIMING=1` (prints the
start-up timeline), `DISPATCH_BENCH=interact|scroll-list|scroll-columns`.

## Ship it

`scripts/package-macos.sh` builds `dist/Dispatch.app` and
`Dispatch_<version>_universal.dmg`: this window (universal, as
`Contents/MacOS/dispatch-app`), `dispatch-core` beside it, bundle id
`foo.dispatch.Dispatch`, signed by team 6G9AQYBJ47, notarized with
`NOTARY_PROFILE=notary`. Keep `web/src-tauri/Cargo.toml` and `tauri.conf.json`
at the workspace's version (the script checks). `DISPATCH_CORE_PREBUILT` puts
an already-built universal core in instead of building one.
`scripts/update-test.sh <dmg> <version>` proves an installed 1.0.x updates
into it.
