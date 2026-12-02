# Phase 8 decision: what the app is built on

2026-11-11. Answers the eight questions in
`dispatch-core/docs/plans/2026-11-12-app-phase-8-spike.md`. Every number below
was measured on one machine: an Intel Mac (x86_64, 16 threads, 16 GB, macOS
26.6.2, Xcode 26), Rust 1.99.1, against `dispatch-core` `main` at `11dd57d`
built from a clean export. **Observed** means I ran it and read the output or
the screenshot; **assumed** means I did not.

The window was checked by screenshots of the app's own window
(`tools/shot.sh`, `screencapture -l<id>`), by numbers the app prints, and by a
terminal screen dumped as text. Nobody has used it with a mouse and keyboard.

## The short answer

Build phase 9 on **gpui-pre (an exact pin) and gpui-shell from crates.io**,
with no vendored copies until a concrete bug needs one. It ran the mod, reloaded
it, and kept the last good panel the first time it was tried. The price is
binary size (about 31 MB more than GPUI alone) and two small gaps the host must
work around. Draw terminals with `alacritty_terminal` for now, and decide
between it and Ghostty when phase 3's held terminals exist.

## The answers

### 1. Which GPUI, pinned how

**Use `gpui-pre = "=0.3.12"` and `gpui-pre-platform = "=0.3.12"` from
crates.io, with the `font-kit` and `runtime_shaders` features.** Move it only
together with gpui-shell, which pins the same exact version.

| Variant                                            | Built | Window opened and quit by itself | Notes                                                                                   |
| -------------------------------------------------- | ----- | -------------------------------- | --------------------------------------------------------------------------------------- |
| `gpui = "=0.2.2"` (Zed's own published crate)      | yes   | yes, exit 0                      | Older API (`Application::new()`); nothing in gpui-kit uses it                           |
| `gpui-pre = "=0.3.12"` (weekly snapshot of Zed)    | yes   | yes, exit 0                      | What gpui-shell 0.9.1 pins; one API difference from 0.2.2 in this code (`cx.update`)    |
| herdr's patched `gpui-pre 0.3.8` (`vendor/`)       | no    | not run                          | Building code cloned from herdr's repository was refused by this session's permissions |

Observed:

- **Both builds needed `runtime_shaders`.** Xcode 26 no longer ships the
  offline Metal compiler; the first build failed with "missing Metal Toolchain;
  use: xcodebuild -downloadComponent MetalToolchain". With the feature, shaders
  compile at start. herdr uses the same feature. CI will hit this too.
- Clean build of an empty window: about 2 to 3 minutes. Clean debug build of
  the whole spike app: 8 min 46 s; clean release (thin LTO): 6 min 5 s.
- herdr's copy, read but not built: it vendors gpui-pre and its platform
  crates at 0.3.8 with 37 `HERDR:` patch markers across gpui-pre, -apple,
  -macos, -linux, -windows and -wgpu (an idle window stops waking every
  vsync, frame capture without test-support, terminal cell metrics, a Windows
  dead-key fix, a Linux snapping fix), plus taffy (1), quickjs-jit-runtime
  (4) and gpui-kit (65 in 26 files). crates.io is already at 0.3.12, four
  snapshots past herdr's pin.
- I did not see herdr's idle-vsync problem on 0.3.12: an idle spike window
  drew 0 frames and used 0.4% CPU (observed, macOS only).

To finish this answer, someone allowed to build herdr's tree should build the
window in `spikes/window-gpui-pre/src/main.rs` against `gpui-pre =0.3.8` with
`[patch.crates-io]` paths into herdr-app `17eac39`'s `vendor/`, as herdr's own
`Cargo.toml` does.

### 2. How mods run

**Use gpui-shell 0.9.1 from crates.io, without default features
(`features = ["quickjs"]`), behind our own `dispatch` host module.** Do not
vendor it. Keep the `dispatch` module the only API mods import from us, so the
engine can be swapped later without touching mods' calls into Dispatch.

Two things were built and run:

| | gpui-shell (`crates/app`) | Thin layer of our own (`spikes/thin-mods`) |
| --- | --- | --- |
| Our code | ~200 lines (`mods.rs`) | ~260 lines (engine, tree mapping, reload) |
| Release binary | 39.5 MB (app incl. terminal) | 8.2 MB (vs 7.0 MB for an empty window) |
| Crates in the build | 714 | 383 |
| Mod frame CPU, 15 sessions at 60 Hz | p50 6.7 to 7.7 ms (whole window, with terminal) | p50 4.5 to 4.9 ms, of which JS 0.9 to 1.1 ms (no terminal) |
| Native Rust list, same window | p50 5.2 to 6.7 ms | n/a |
| Styling surface | All of GPUI's style methods, generated (snake_case names) | Only what we map by hand (7 style keys, 4 elements) |
| Events, hover, ids, retained state | Yes, built in | Not built (`onClick` is described but not wired) |
| Reload, keep last good, error banner | Built in | Written by us, works |
| Type file | Generated, 22,472 lines | None |

Observed: the mod costs about 1 to 2 ms a frame more than the same list in
Rust. Most of a frame is GPUI's own layout and text, not JavaScript.

Problems with gpui-shell found here:

- **Default features pull in a web view** (`wry`), which the spec rules out.
  Turn them off.
- The `quickjs` feature also brings an HTTP client and a WebSocket client
  (reqwest, tungstenite). Most of the 31 MB is gpui-shell, quickjs-jit and
  gpui-kit's dependencies (assumed from the crate graph, not measured per
  crate).
- **The reason a reload failed is private to the view.** The host cannot read
  it to write `<mod>.error` beside the file, as the spec asks. The spike works
  around it by loading a throwaway copy on every change (`check_errors`).
  **Errors thrown while rendering are not caught by that**: the window shows
  "Render failed" and keeps the last good panel, but no `.error` file is
  written. Phase 9 needs a small public accessor upstream (or a patch).
- It is versioned "M0, not a stable interface" and moves weekly with
  gpui-pre. Expect to fix the host on each bump.

The thin layer would be cheaper to ship and own, but every element, style and
event a mod author wants becomes our work forever. gpui-shell gives that for
free and is already what herdr's mods prove at size (`win98` is 3,000 lines of
mods). Revisit only if binary size becomes a real complaint.

### 3. Does reload work

**Yes.** Observed with `tools/reload-test.sh` on a debug build:

| Save | Visible after | What showed |
| --- | --- | --- |
| Edit the header text and a color | 631 ms | The new panel (`step5-b-edited.png`) |
| A syntax error | 841 ms | The last good panel under a "Reload failed: SyntaxError…" banner; `mods/sessions.error` written with file, line and column (`step5-c-broken.png`) |
| Fix it | 789 ms | The fixed panel; `.error` removed (`step5-d-fixed.png`) |
| A `throw` inside `render` | — | Last good panel under "Render failed: boom in render"; no `.error` (see question 2) |

The times are save to a changed screenshot, so they include
`screencapture`'s own cost. gpui-shell polls every 250 ms and waits ~200 ms
for the editor to finish writing; a notify-based watcher would cut that to
milliseconds (assumed, from its own docs).

### 4. Can it follow the core

**Yes.** Observed against the real core (`DISPATCH_CORE_HOME` under
`/tmp`, `DISPATCH_SESSION=app-spike`):

- `crates/core-client` is generated from `schema/dispatch.openrpc.json` by
  `build.rs`: one typed function per method, a struct per object, an `Event`
  variant per `x-events` entry, and `Unknown` for event types it does not know.
- The window subscribes, takes the snapshot, applies events in `seq` order,
  and redraws once per batch. A project added from the CLI three seconds after
  start appeared on screen (`step3-sessions-list.png`, seq 7).
- A `seq` gap is detected and counted (unit test). On `missed` the feed
  subscribes again; that path was not exercised against the core.
- **Sessions came from a stub, not the core**, because the core has none until
  phase 3. `crates/stub-core` speaks the same protocol (snapshot with
  `sessions`, `session.updated` events with `seq`) on its own socket. The
  window follows both at once.
- Each event's apply rule is prose in the schema, so `Mirror::apply` is written
  by hand. If the schema gave the rule as data (append to / remove from /
  replace by id in a named list), the client could apply new events without a
  rebuild. Worth raising with phase 2.
- `core status` does not start a core; `project list` does. The client starts
  one that way.

### 5. Can it show a terminal

**Yes, with a stub.** One pane runs a local shell in a pty through
`alacritty_terminal` 0.26 (the crate Zed uses). Observed
(`step6-terminal.png`, and the screen dumped as text by
`SPIKE_TERM_SCRIPT=1`):

- Keys typed through the window's own key dispatch reached the shell.
- 16 colors and 256-color backgrounds draw; the cursor draws.
- Resizing the pane resized the grid and the pty: `stty size` printed `60 56`,
  matching the grid. (AeroSpace, the tiling window manager on this machine,
  resized the window several times on its own, which exercised this
  repeatedly.)
- `seq 1 300000` through the pane: frame CPU p95 8.7 ms, no stall after it.

Not done: scrollback with the mouse, selection and copy, IME and dead keys,
mouse reporting, wide characters checked by eye, ligatures, and attaching to a
core-held terminal (phase 3 is not ready). herdr uses Ghostty for this and says
it is most of what makes herdr feel good; that is the real comparison to make
once held terminals exist. Ghostty needs Zig in the build (assumed from
herdr's `ghostty-sys`).

### 6. Is it fast enough

**Yes for fifteen sessions, with room; not yet for a hundred and fifty.**
Release build, sessions changing every 16 ms each, the mod list and a terminal
in one window, CPU time from the start of the window's render to the end of
its paint:

| Load | Frames/s | Frame CPU p50 | p95 | max | Memory |
| --- | --- | --- | --- | --- | --- |
| 15 sessions, mod (~730 events/s) | 47 | 6.7 to 7.7 ms | 8.7 ms | 18 ms | 82 MB RSS, 37% of one core |
| 15 sessions, Rust list | 48 | 5.2 to 6.7 ms | 7.3 ms | 7.4 ms | — |
| 150 sessions, mod (~6,300 events/s) | 30 | 24.5 ms | 27 ms | 30 ms | — |
| Idle | 0 | — | — | — | 70 MB RSS, 0.4% CPU |

The frame interval p95 is 33 ms in every busy run: about one frame in twenty
misses a vsync because events arrive on their own clock. Frame CPU does not
include GPU time (not measured). At 150 rows, phase 9 needs a virtual list
(gpui-shell has one) and refreshes only for mods whose data changed, as herdr
tracks per mod. On Apple Silicon these numbers should be lower (assumed).

### 7. Does it build everywhere we ship

- **macOS x86_64: yes.** Release binary 39.5 MB stripped, thin LTO. It links
  only system frameworks. Start to first frame: 306 to 735 ms, median 375 ms
  (five runs); the mod mounts in 5 to 11 ms. No `.app` bundle, signing or
  notarizing was tried.
- **macOS arm64: not built** (no machine). herdr ships it; assumed to work.
- **Linux: not built.** Docker's daemon was not running and I did not start
  it. herdr builds Linux x86_64 and arm64 on ubuntu-22.04 with
  `libxcb1-dev libxkbcommon-dev libxkbcommon-x11-dev libwayland-dev libvulkan-dev
  libfontconfig-dev libfreetype-dev`, and says Linux needs a working Vulkan
  driver. Next step: the same packages in CI, and `gpui_platform` with the
  `x11` and `wayland` features.
- **Windows: not built.** herdr ships Windows x86_64 from windows-2022 and
  carries 7 Windows patch markers (dead keys through native text input among
  them). The terminal pty would use ConPTY through `alacritty_terminal`
  (assumed). The client uses a Unix socket; the core's Windows binding (a
  named pipe) does not exist yet.

### 8. What a mod author sees

The app writes the app folder on every start (`$DISPATCH_APP_HOME`, default
`~/.config/dispatch-app`):

- `mods/<name>/main.js`: a class extending `View` with a `render(cx)` that
  returns GPUI elements from `gpui-kit` and `gpui-base`
  (`defaults/mods/sessions/main.js`, 46 lines).
- `dispatch.d.ts`: our module, 25 lines: `sessions(filter?)`, `projects()`,
  `status()`, `run(command, args)`.
- `gpui-kit.d.ts` (22,472 lines, 800 KB) and `jsconfig.json`, written by
  gpui-shell, so an editor checks every call.
- Errors: a banner across the mod's panel ("Reload failed" or "Render
  failed", with a Details toggle and a copy button), the last good panel kept
  underneath, and `mods/<name>.error` with file, line and column for load
  errors.

Not written yet, and phase 9's to write: the guide (`AGENTS.md` in the app
folder, herdr's is 1,075 lines), and `dispatch-app check <mod>` (gpui-shell has
`ShellRuntime::check`, which needs a hidden window).

## What to build on in phase 9

1. A fresh repository, as planned. Keep: the generated client approach, the
   feed-then-batch-then-refresh loop, the `dispatch` host module, the app
   folder written on start.
2. gpui-pre `=0.3.12` and gpui-shell `=0.9.1`, no default features, bumped
   together. A CI job that builds on macOS and Linux from day one.
3. Upstream asks for gpui-shell, before any vendoring: a public reload/render
   error accessor; an event-based watcher.
4. Per-mod read tracking (only refresh mods whose data changed) and a virtual
   list before the sessions view grows.
5. Terminals: `alacritty_terminal` until held terminals exist, then a
   side-by-side with Ghostty on scrollback, selection, IME and throughput.

## What it will cost

Assumed, from what this spike took: the mod runtime and the client are cheap
(days). The terminal pane done well is the largest single item (weeks), as
the plan warned. Keeping up with weekly gpui-pre snapshots is ongoing work
(hours per bump, more when GPUI changes an API). Binary size starts near 40 MB
before any views.

## What needs a person

- Look at the window and use it: hover, click a session (it logs
  `mod-command session.open`), type into the terminal, resize by hand, check
  text crispness and colors on a Retina display.
- Build herdr's patched GPUI (question 1, third row) on a machine where that
  is allowed.
- A Linux and a Windows build.
- Decide whether 40 MB for the app before views is acceptable.

## How to rerun

```sh
cargo build --release -p dispatch-app -p stub-core
DISPATCH_CORE_BIN=/path/to/dispatch-core tools/run.sh release   # the window
tools/reload-test.sh                                              # question 3 (debug build)
tools/measure.sh                                                  # questions 6 and 7
```

`tools/run.sh` uses `/tmp/app-spike/core-home` and `DISPATCH_SESSION=app-spike`,
never `~/.dispatch`. Raw measurements: `docs/measurements/`.
