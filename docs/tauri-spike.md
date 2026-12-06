# Spike: the window on Tauri v2 + React + shadcn

> **Decided 2026-12-06: switch.** The spike became the window's foundation
> in `web/` (see `web/README.md`); panels are ported with `web/PORTING.md`.
> The numbers below are the spike's, from 2026-12-03.

2026-12-03. A 1–2 day test of moving Dispatch's window from GPUI to Tauri, so
the full switch can be decided. The spike is `web/` (see its README); the GPUI
app is untouched. Every number was measured on one machine: the Intel Mac
(x86_64, 16 threads, 16 GB, macOS 26), against one scratch core
(`DISPATCH_CORE_HOME=/private/tmp/dwx/core`, session `spike`) seeded with
`tools/seed.py`, a fake-agent Overseer conversation, and a `perf` project of
1,000 tasks. **GPUI** means the shipped 1.0.2 build
(`~/Applications/Dispatch.app`), run through `tools/dev.sh` with `DEV_APP`.
**Tauri** means `web/` built with `pnpm tauri build` (release, thin LTO).

## Recommendation

**Switch.** The Tauri window looks like the app Wyat wants on day one,
because it reuses the old desktop app's shadcn and `ui/ai` components as
they were. It keeps every Rust crate with logic in it (feed, mirror, core
client, settings, commands, keys, Hub, and the 1.0.2 updater, unchanged), and
mods get simpler: a panel becomes a typed React file the agent edits, with
hot reload.

What it costs:

- **Time: 6–8 person-weeks**, about 3 calendar weeks with agents porting
  mods in parallel after one week of host work (table below).
- **Memory: the same to 1.6× at idle.** Tauri measured 229–323 MB across
  the app and its WebKit processes; GPUI measured 201–240 MB. Both had the
  window on screen and the same 1,014 tasks loaded.
- **Slower start and scroll on this Mac.** The window shows about a second
  later (2.9 s against 1.8 s, measured under load). The 1,000-task board
  scrolled at 37–57 fps rather than 60. Both need a quiet re-run before
  they are trusted.
- **A WebKit dependency.** The page renders in the system's WebKit, so we
  can't patch its bugs, and other platforms would render with
  WebKitGTK/WebView2.

What it gains besides the look: a window 5× smaller (7 MB against 38 MB per
architecture), UI edits that show instantly with no Rust build (a Rust change
costs 2–4 min here), and a virtualized board. GPUI's board renders every
row: with 1,000 tasks it took 4 s to open, and while 1,000 tasks were being
created the window stopped answering for over 35 s.

Do it as one release: no mixed GPUI/Tauri period, and no mod compatibility
layer. The 26 mods are rewritten as `panel.tsx` files, and the shipped
`defaults/mods` move with them.

## What was built

- **The Rust side** (`web/src-tauri/src/main.rs`, ~300 lines) is a thin host
  over the crates the GPUI window already uses: `model::follow` finds or
  starts the core and streams the snapshot and events, `model::Mirror` keeps
  the state (the webview never applies events itself), `core_client` makes the
  calls and refuses names that are not in the schema's method table, and
  `app_core` reads the app folder and settings (`core.bin`). It emits
  `core://state`, `core://lists` (only the lists an event changed),
  `core://overseer` and `core://flagged` to the webview.
- **Typed commands**: `scripts/gen-core-types.mjs` turns
  `schema/dispatch.openrpc.json` into `src/core/methods.gen.ts` (all 198
  methods, params and results), so `call('overseer.say', {text, conversation})`
  is checked by `tsc`, the same way `core-client`'s `build.rs` generates Rust.
- **Overseer**: the conversation with Markdown, tool calls as chips, flags as
  cards, the composer (`PromptBar` with the model picker), "Needs you" with
  each item's answers as buttons (`overseer.answer`), and "Coming in". Sends go
  through `overseer.open` + `overseer.say`, as the GPUI mod does.
- **Board**: tasks by status as a grouped list or as columns, filter by words
  and priority, a project picker, and a task sheet (`task.get`: fields, body,
  records). Both layouts are virtualized (`@tanstack/react-virtual`).
- **Frame**: sidebar (the old app's `SidebarNav`), an inset rounded panel,
  the window's drag region with the traffic lights over the sidebar, core
  status, and a system/light/dark switch.
- **Look**: copied, not re-made. The old desktop app's shadcn kit (Base UI
  primitives) and `ui/ai` components, its tokens and Tailwind 4 theme, from
  the TS monorepo at `b97967413^` (the last commit before `packages/ui` became
  `ui-legacy` and was replaced). Dark mode was switched from the media query
  to `data-theme`, so it follows the system or the person's choice.

## Screenshots

Same core, same data, same moment. GPUI on the left, Tauri on the right
(`docs/shots/tauri-spike/pairs/`).

| View | Dark | Light |
| --- | --- | --- |
| Overseer | ![](shots/tauri-spike/pairs/overseer-dark.png) | ![](shots/tauri-spike/pairs/overseer-light.png) |
| Board, list | ![](shots/tauri-spike/pairs/board-list-dark.png) | ![](shots/tauri-spike/pairs/board-list-light.png) |
| Board, columns | ![](shots/tauri-spike/pairs/board-columns-dark.png) | ![](shots/tauri-spike/pairs/board-columns-light.png) |

What the pairs show besides taste: GPUI prints the Overseer's Markdown raw
(`**Needs you**`), the Tauri one renders it; GPUI's composer is a plain box,
the Tauri one is the `PromptBar` with its model picker. The GPUI frame has
more in it (Coming in / Going out columns, more nav, Customize) because it is
the whole app; the spike frame only has what the two views need.

## Numbers

**Read the timings with care.** Other sessions were building the iOS app on
this Mac the whole afternoon (30 clang processes and a Simulator). The load
average ran from 8 to 500, and no run was on a quiet machine. Sizes and
memory don't depend on load. Start and scroll times do, and each comes with
the load it ran at. `web/scripts/measure.py` and `DISPATCH_WEB_BENCH` re-run
everything in about five minutes.

| | GPUI 1.0.2 | Tauri spike |
| --- | --- | --- |
| Window binary, x86_64 slice | 38.4 MB | **7.1 MB** (frontend embedded) |
| Window binary, universal | 73.7 MB (measured) | ~14 MB (estimated, ×2) |
| `Dispatch.app`, universal, with the core (38.6 MB) | 107 MB (measured) | ~53 MB (estimated) |
| Idle footprint, window on screen, 1,014 tasks, 15 s idle | 201 / 209 / 240 MB (one process, three runs) | 229 / 323 MB (app 86 + WebContent 207 + GPU 26 + Networking 4, two runs) |
| Cold start: process start to window on screen, median of 5 (load 8→18) | **1.79 s** (1.59–2.10) | 2.90 s (1.82–3.09) |
| Cold start: to first frame with the core's data | ≈ window on screen | 4.05 s (2.73–4.72) |
| Opening the 1,000-task board | 4.2 s until the window answered again (not virtualized: every row is drawn) | renders the visible rows only |
| 1,000 tasks created in 7 s (~140 events/s) | window stopped answering for over 35 s | not measured |
| Scrolling the 1,000-task board, 60 px a frame, 600 frames | not measured (see Gaps) | list 37–50 fps (load ~50), 30–39 fps (load ~70); columns 45–57 fps (load ~50), 34–38 fps (load 200–500) |

What the numbers say:

- **Size**: Tauri's window is a fifth of GPUI's, because the renderer is the
  system's WebKit rather than linked in.
- **Memory**: about the same to 1.6× more. WebKit's content process holds the
  page and a second copy of the state (the Rust mirror keeps the first). Keeping
  state in one place (the webview only, or Rust only with per-view queries)
  would cut it.
- **Start**: GPUI shows its window sooner; Tauri spends about a second
  starting WebKit and another getting data on screen. Under this load neither
  number is the true one. The old decision doc measured GPUI's window at
  0.3–0.4 s on a quiet machine.
- **Scroll**: the Tauri board missed 60 fps on this loaded Intel Mac,
  painting a 3,400-pixel-wide Retina window. The full-width list is slower
  than the narrow columns, so the limit is paint area, not JavaScript. Worth
  re-running quiet, and on Apple Silicon, before deciding on this number
  alone.

## How mods work in web form

"Every panel is a file your agent edits" survives, and the files get simpler:
a panel is `<app folder>/web-mods/<name>/panel.tsx`, an ordinary React
component.

```tsx
import { useTasks } from 'dispatch';
import { ListRow, StatusGlyph } from '@dispatch/ui';

export default function ReviewQueue() {
  const tasks = useTasks().filter((t) => t.fields.status === 'review');
  return tasks.map((t) => <ListRow key={t.id} title={String(t.fields.title)} status={<StatusGlyph status="review" />} />);
}
```

- The Rust side lists the folder, serves a mod's source, and polls the files
  every 300 ms (like the GPUI app), emitting `mods://changed`.
- The webview compiles the file with sucrase (TypeScript + JSX), wraps it as
  an ES module and imports it from a blob URL. No `eval`: the CSP allows
  `blob:` scripts and nothing else from outside the bundle.
- A mod may import only `react`, `dispatch` (the core's data hooks and the
  typed `call`) and `@dispatch/ui` (the shadcn kit). Anything else fails with
  a clear message. `src/mods/mod-api.d.ts` types both, so an agent's edit can
  be checked with `tsc` before the window loads it.
- A file that does not compile, or a component that throws, keeps the last
  good panel and shows the error above it, as GPUI mods do.
- Proved with `mods/review-queue/panel.tsx`: edited on disk while the window
  ran, the change showed within ~2 s; a syntax error kept the old panel with
  the error above it; reverting restored it
  (`docs/shots/tauri-spike/mod-{a-original,b-edited,c-broken,d-fixed}.png`).

Two things the full version needs that the spike leaves out:

1. **Tailwind classes a mod invents.** The app's CSS is compiled at build
   time from the classes in its own source (and the shipped mods). A class an
   agent adds to a mod later, that nothing else uses, has no CSS. Fix: ship
   Tailwind's in-browser compiler for mod files only (Tailwind 4 has one), or
   restrict mods to the kit's components plus `style={}`. About a day.
2. **The mod API beyond data.** The GPUI host gives mods `args()`, `run()`
   (app commands), `theme()`, `localStorage`, timers, keys. In React these are
   a dozen hooks (`useArgs`, `useCommand`, ...) over the same Rust code
   (`app_core::commands`, `keys`). The mods' own logic (filters, grouping,
   graph layout) is plain JS and moves as is: `graph/layout.js` and
   `graph/model.js` (745 lines) have no GPUI imports.

## What the full switch takes

### The Rust crates: kept or replaced

| Code | Lines | Fate |
| --- | ---: | --- |
| `crates/core-client` | 450 + build.rs | **Kept** as is. |
| `crates/model` (feed, mirror, find, overseer, run_logs, teammates) | 1,900 | **Kept** as is: the spike uses `follow`, `Mirror`, `find`. |
| `crates/app-core` (settings, app folder, layouts, commands, keys, theme, shipped files) | 2,810 | **Kept**. `theme.rs` tokens become CSS variables (~a day). |
| `dispatch-app/src/update.rs` (auto-update, 1.0.2) | 539 | **Kept** unchanged: no GPUI in it. Needs a small UI (a toast and a button). |
| `dispatch-app/src/{cli,control,customize,hub,shot,sound}.rs` | 1,926 | **Kept**: no GPUI in them. The control socket's ops (`status`, `run`, `key`, `click`, `shot`) call into the webview instead of the GPUI frame. |
| `dispatch-app/src/{app,frame,api,mods,assets}.rs` | 3,527 | **Replaced** by the Tauri host (the spike's 300 lines grow to ~1,200) and React. |
| `dispatch-app/src/terminal.rs` (alacritty grid, drawn by GPUI) | 721 | **Replaced** by xterm.js fed from `terminal.attach` output. The old Tauri app did exactly this. |
| `defaults/lib/ui.js` (the hand-drawn kit) | 631 | **Replaced** by the shadcn kit (already in `web/src/ui`). |

So roughly 7,600 of the 12,200 Rust lines stay as they are, and every part with
business logic (feed, mirror, commands, keys, settings, hub, updater) is in
the kept half.

### Auto-update keeps working

The 1.0.2 updater takes the newest `app-v*` release with
`Dispatch_<ver>_universal.dmg`, checks the app inside is signed by team
`6G9AQYBJ47` as `foo.dispatch.Dispatch`, swaps the bundle, restarts the bundled
core and relaunches `Contents/MacOS/dispatch-app`. Nothing in it is GPUI. So
the Tauri build ships with identifier `foo.dispatch.Dispatch`, its binary
named `dispatch-app` (Tauri's `mainBinaryName`), `dispatch-core` beside it
in `Contents/MacOS`, built universal (`--target universal-apple-darwin`) and
signed and notarized by `scripts/package-macos.sh`'s existing DMG steps. A
1.0.x GPUI app then updates itself into the Tauri app like any other release,
and the Tauri app keeps updating with the same `update.rs`. Tauri's own updater
plugin is not needed. Not tried end to end in this spike: building a signed
universal DMG needs the Developer ID.

### The 26 mods

The task named 21; `defaults/mods/` has 26 today (five are Customize's
sub-panels). Sizes: **S** = half a day or less, **M** = 1–2 days,
**L** = 3+ days, for one person, rewriting GPUI-JS views as React on the kit.

| Mod | Lines | Size | Notes |
| --- | ---: | :-: | --- |
| board | 302 | S | Done in the spike; add label filter, the "not yet synced" mark. |
| sidebar | 438 | S | Frame done; add projects, Customize, the user row. |
| topbar | 171 | S | Breadcrumb and the search box (a `Command` palette). |
| statusbar | 52 | S | |
| goingout | 114 | S | |
| sessions | 183 | S | |
| hub | 178 | S | `hub.rs` kept. |
| customize-files | 223 | S | |
| customize-live | 152 | S | |
| customize-nav | 150 | S | |
| overseer | 519 | M | Core done; add reply-to, welcome, earlier lines, agent/effort pickers. |
| comingin | 297 | M | Needs you done; teammate mail, read marks, question choices. |
| task | 278 | M | Editing fields, comments, claims. |
| terminal | 78 | M | Small mod, but the host work: xterm.js + the attach stream. |
| docs | 207 | M | |
| projects | 277 | M | |
| timeline | 283 | M | |
| threads | 264 | M | |
| week | 351 | M | |
| allocation | 384 | M | |
| team | 406 | M | |
| settings | 385 | M | Includes Linear setup. |
| customize | 266 | M | |
| customize-look | 205 | M | Theme editing becomes CSS tokens. |
| run | 788 | L | Run logs (wire `FeedMsg::RunLog`/`RunEntry`), diffs, gates. |
| graph | 2,155 | L | `layout.js`/`model.js` reused; drawing becomes SVG or canvas. |

10 S, 14 M, 2 L. With the host work (mod hooks, theme tokens, keys and
palette, control socket, terminals, runtime Tailwind, packaging: about 12
days), the total is **6–8 person-weeks**. The mods are independent once the
host exists, so they run in parallel: about **3 weeks of calendar time** with
agents working the mod list after a week of host work.

## Gaps and caveats

- **GPUI scroll smoothness was not measured**: this shell cannot post input
  events (no Accessibility), and GPUI 1.0.2 has no frame counter for a mod's
  scroll (its `frames` counts top-level re-renders). What was measured instead
  is in the table. The fair check is a minute by hand: open the `perf` board in
  each and fling.
- The spike's frontend is 867 KB of JS (255 KB gzipped) in one chunk;
  splitting it is easy and was not done.
- The window is the system WebKit. Fine on macOS 13+ (the GPUI app's floor is
  the same), but a WebKit bug can't be patched by us, and Linux/Windows would
  render with WebKitGTK/WebView2.
- Every Rust change still compiles on this Intel Mac: a clean release build
  took 15m48s, an incremental one 2–4 min (thin LTO). Frontend changes are
  instant (Vite) and need no Rust build at all.
