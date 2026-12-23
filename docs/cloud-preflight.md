# Cloud preflight: porting panels to web/ from a Linux cloud session

2026-12-06. Checked whether a cloud session (Ubuntu 24.04, x86_64, 4 cores,
15 GB, no GPU) can build and verify a panel port end to end: core, `web/`,
the Tauri host, and screenshots. **It can.** The only addition is a dev-only
bridge, because the spike had no way to run the UI outside Tauri.

## What was run, and how long it took

| Step | Result | Time |
| --- | --- | --- |
| Clone `Riffle-Works/dispatch-core` (private) to `../dispatch-core` | OK, once the repo was added to the session | 1 s (shallow) |
| Rust 1.99.1 (`rust-toolchain.toml`) | rustup fetched it on first use | 14 s |
| `cargo build -p dispatch-core` (debug, clean) | OK | 1 m 10 s |
| `web/`: `pnpm install` | OK (pnpm 10.28, Node 22 preinstalled) | 3 s |
| `web/`: `tsc --noEmit` | OK, no errors | 8 s |
| `web/`: `vite build` | OK (867 KB JS, as on the Mac) | 1–2 s |
| apt: WebKitGTK and the rest of Tauri's Linux deps, plus Xvfb | OK | 34 s |
| `web/src-tauri`: `cargo build` (debug, clean) | OK, no warnings | 1 m 25 s |
| `web/dev-bridge`: `cargo build` (debug, clean) | OK | 18 s |
| Seed (`tools/seed.py`, via the core's CLI) | OK | <1 s |
| Playwright: 6 screenshots (Overseer, Board list and columns, dark and light) | OK, no console errors | 15 s |
| Live events: `task.create` from the CLI to the row on screen | OK | 54–72 ms |
| The `review-queue` web mod (sucrase in the browser) | OK | |
| The real Tauri binary under Xvfb (WebKitGTK), screenshot with `import` | OK: Board with live data, first data frame 2.7 s after start | |

None of the dispatch-app crates depend on `../dispatch-core` at compile
time: the schema is vendored in `schema/`. The core is only needed as a
running program (`DISPATCH_CORE_BIN`).

Not tried: `pnpm tauri build` (release bundle). On Linux it would make a
.deb/AppImage, which tells us nothing about the Mac bundle; packaging,
signing and the universal DMG stay on the Mac.

## The dev bridge (new, dev only)

Outside Tauri the spike's `store.ts` connects to nothing (`inTauri` is false)
and every `invoke` fails, so `vite dev` in a browser shows an empty window.
Two small pieces make it work, with no view code changed:

- `web/dev-bridge/` (~370 lines of Rust, its own workspace, no Tauri, no
  WebKit). The same `model::follow` + `Mirror` as `src-tauri`, serving the
  host's commands as `POST /invoke/<command>` and its events as SSE on
  `GET /events`, on 127.0.0.1:5180. **It copies `on_feed` and the mod
  commands from `src-tauri/src/main.rs`; keep them in step** (or move the
  shared part into a small lib crate once the host settles).
- `web/src/dev/bridge.ts`, imported first in `main.tsx`. When
  `import.meta.env.DEV` and `VITE_DISPATCH_BRIDGE` are set and there is no
  Tauri, it installs Tauri's own `mockIPC` (`@tauri-apps/api/mocks`), sends
  commands to the bridge and re-emits its events. Nothing of it reaches a
  production build (checked: `dist/` has no trace of it).

URL options for screenshots: `?view=overseer|board|mod:<name>`,
`?theme=dark|light`, `?board=<project>:<list|columns>`.

`tools/seed.py` gained `SEED_CORE_BIN`: with it set, it calls
`dispatch-core call <method> <json>` (with the caller's `DISPATCH_CORE_HOME`
and `DISPATCH_SESSION`) instead of the GPUI app's `run`, which does not
build on Linux.

## Setup for a fresh cloud session

The session needs both repos: `Riffle-Works/dispatch-app` and
`Riffle-Works/dispatch-core` (cloned beside it as `../dispatch-core`).

```bash
sudo apt-get update && sudo DEBIAN_FRONTEND=noninteractive apt-get install -y libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev libayatana-appindicator3-dev librsvg2-dev build-essential pkg-config libssl-dev xvfb imagemagick
```

```bash
cd ../dispatch-core && cargo build -p dispatch-core
```

```bash
cd ../dispatch-app/web && pnpm install
```

```bash
web/scripts/cloud-dev.sh
```

```bash
node web/scripts/shots.cjs /tmp/shots
```

`cloud-dev.sh` starts a scratch core (`BASE`, default
`/tmp/dispatch-web-dev`), seeds it once, builds and starts the bridge, and
starts vite on :5179. `shots.cjs` takes the six default shots, or the ones
named (`node web/scripts/shots.cjs /tmp/shots mod:review-queue:dark`), and
exits 1 on any console error. Playwright and Chromium are preinstalled in
cloud sessions; elsewhere, use your own.

Only the apt line is needed for the Tauri host. A panel port that touches
only React needs none of it; one that touches `src-tauri` should still
`cargo build` there. To see the real window:

```bash
Xvfb :99 -screen 0 1440x900x24 &
```

```bash
cd web/src-tauri && DISPLAY=:99 DISPATCH_WEB_VIEW=board ./target/debug/dispatch-web &
```

```bash
DISPLAY=:99 import -window root /tmp/shots/tauri.png
```

## What a cloud port can and cannot verify

Can: types (`tsc`), the build, the panel against a real core with seeded
data and live events, light and dark, console errors, and the Tauri host
compiling and rendering in WebKitGTK.

Cannot: how it looks in the Mac's WebKit (fonts, vibrancy, traffic lights),
Mac start-up and scroll numbers, and packaging. Chromium and WebKitGTK are
close to Safari but not the same; a final look on the Mac per batch of
panels is still worth it.

Seed data gaps: `seed.py` makes no Overseer conversation and its blocked
terminal does not show in "Needs you" on this core (`overseer.attention`
returns only the two reviews), so the Overseer shows its empty state.
Panels that need runs, docs, threads, teammates or a conversation will need
more seeding.
