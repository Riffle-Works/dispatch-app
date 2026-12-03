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
  threads, docs, settings, statusbar, hub, the Customize area (customize-nav,
  customize, customize-files, customize-look, customize-live) and the
  planning view: week, allocation, projects, timeline, graph). The default
  layout puts the
  sidebar on the left and opens on the Overseer between what is coming in
  and what is going out.
- `docs/commands.md` (generated), `docs/mod-api.md`, `docs/core-changes.md`.
- `spikes/`: the phase 8 spike, kept as built.

## Change it with an agent

The window is files in the app folder (`$DISPATCH_APP_HOME`, else
`~/.local/share/dispatch/app`; `~/.config/dispatch-app` through 1.0.1): each panel a small JavaScript file under `mods/`,
each theme a JSON file under `themes/`, the arrangement under `layouts/`, and
`AGENTS.md` there explaining all of it to whoever edits. So a person can ask
Claude or Codex to change anything, and the window reloads as the agent
saves. **Customize** (the sidebar's row, the header's button, or
`cmd-shift-c`) is the area for it, a layout of its own the window switches
into and back out of: the agent's conversation in the middle (`app.customize`
starts the person's coding agent in a core-held terminal whose folder is the
app folder), what there is to change, mods, themes, layouts and keys, shipped
or yours, with their errors, the look, the hub, and beside it all what just
changed, whether it loaded, and Undo. An agent checks its work with
`dispatch-app check <mod>`, `dispatch-app status` and `dispatch-app shot
out.png`.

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

## Updates

The app updates itself (`crates/dispatch-app/src/update.rs`). Soon after it
opens, and every six hours, it reads the same releases list as `install.sh`
and takes the newest non-draft, non-prerelease `app-v*` release. When that is
newer than itself a card at the foot of the sidebar says so. On **Update and restart**
(`update.install`) it downloads `Dispatch_<ver>_universal.dmg`, checks that
the app inside is `foo.dispatch.Dispatch` signed by team `6G9AQYBJ47` and has
the release's version, and puts it where the running bundle is. Then it
restarts the core on the new version, if the core it uses is the bundle's
own, and reopens the window.

Running agents keep running. Each runs in a terminal whose holder outlives
the core, and the new core reattaches to them, as `dispatch-core update` does.
A window built from source never looks. `DISPATCH_UPDATE_API` points it at
another list: a `file://` or local `http://` one, whose downloads may then be
local too.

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
