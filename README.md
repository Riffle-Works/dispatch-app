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

## Install

On a Mac (Apple silicon or Intel, macOS 11 or later):

```sh
curl -fsSL https://dispatch.foo/install.sh | sh
```

`scripts/install.sh` takes the newest `app-v*` release from
[wsoule/dispatch](https://github.com/wsoule/dispatch/releases), checks that
`Dispatch.app` is signed by team `6G9AQYBJ47`, and installs it into
`/Applications`, or into `~/Applications` when `/Applications/Dispatch.app` is
a different app (the older Dispatch, `dev.dispatch.app`) or not writable. It
links `dispatch-core` and `dispatch-app` into `~/.local/bin`, leaving any
real file already there alone. Or download the DMG from the release and drag
Dispatch to Applications.

The app (`foo.dispatch.Dispatch`) carries its core in
`Dispatch.app/Contents/MacOS/dispatch-core` and finds it there wherever the
bundle is, also when started through a link.

## Release

```sh
just package             # dist/Dispatch_<version>_universal.dmg, signed
```

`scripts/package-macos.sh` builds `dispatch-app` and `dispatch-core` (from
`../dispatch-core`, or `DISPATCH_CORE_REPO`) for both architectures, joins them
with `lipo`, signs the app with the hardened runtime and makes a signed DMG.
It signs with `APPLE_SIGNING_IDENTITY` (default the Developer ID in the login
keychain) and notarizes and staples the DMG when `NOTARY_PROFILE` (a
`xcrun notarytool store-credentials` profile) or `APPLE_ID`,
`APPLE_PASSWORD` and `APPLE_TEAM_ID` are set.

To ship: bump `version` in `Cargo.toml`, then push a tag `v<version>`.
`.github/workflows/release.yml` packages, signs and notarizes on macOS and
publishes the DMG and `install.sh` as release `app-v<version>` on
wsoule/dispatch, never marked latest (the older app's updater reads latest).
The secrets it needs are listed at the top of the workflow.

## Check it

```sh
just check               # fmt, clippy (pedantic, -D warnings), the tests
just check-window        # the tests that open the window (macOS, logged in)
```

Tests that need a core read `DISPATCH_CORE_BIN` (the justfile points it at
`~/Sites/dispatch-core/target/debug/dispatch-core`); each runs its own core
under `/tmp` with its own `DISPATCH_SESSION` and stops it after.

License: FSL-1.1-ALv2.
