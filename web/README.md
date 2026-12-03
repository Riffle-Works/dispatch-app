# web/ — spike: Dispatch's window on Tauri v2 + React + shadcn

A 1–2 day test, not the port. The GPUI app in `crates/dispatch-app` is untouched
and still the shipped window. The findings, numbers and screenshots are in
[`docs/tauri-spike.md`](../docs/tauri-spike.md).

## What is here

| Path | What |
| --- | --- |
| `src-tauri/src/main.rs` | The Rust side (~300 lines). Reuses `model::follow` (find or start a core, subscribe), `model::Mirror` (the state), `core_client` (calls, checked against the schema's method table) and `app_core` (app folder, settings). Pushes changed lists to the webview as `core://lists`, `core://overseer`, `core://state` events. |
| `src/core/store.ts` | The webview's copy of the mirror, read with `useSyncExternalStore`, and `call()`. |
| `src/core/methods.gen.ts` | Every core method's params and result as TypeScript, generated from `schema/dispatch.openrpc.json` by `scripts/gen-core-types.mjs` (`pnpm gen:types`). `call('task.list', {...})` is type-checked. |
| `src/views/Overseer.tsx` | Conversation, composer (`PromptBar`), Needs you and Coming in. |
| `src/views/Board.tsx` | Tasks by status as a list or columns, both virtualized, with filters and a task sheet. |
| `src/App.tsx` | The frame: sidebar, inset panel, theme switch, core status. |
| `src/ui/` | The old desktop app's shadcn kit (Base UI) and `ui/ai` components, copied from the TS monorepo at `b97967413^` (`packages/ui`, before it became `ui-legacy`). |
| `src/styles/` | Its tokens and Tailwind 4 theme, with dark mode switchable (`data-theme`). |
| `src/mods/runtime.tsx` | Web mods: load, compile (sucrase), mount, hot reload. |
| `mods/review-queue/panel.tsx` | The example mod, copied into the app folder on first start. |
| `scripts/measure.py` | Cold start and idle memory, for either window. |

## Run it

```sh
pnpm install
# against a scratch core (never your real one):
export DISPATCH_CORE_HOME=/private/tmp/dwx/core DISPATCH_SESSION=spike DISPATCH_APP_HOME=/private/tmp/dwx/webapp
pnpm tauri dev
```

`DISPATCH_WEB_VIEW=board|overseer|mod:<name>` and `DISPATCH_WEB_THEME=light|dark`
pick how it opens; `DISPATCH_WEB_BENCH=scroll-list|scroll-columns` runs the
1,000-task scroll test and quits.

## Mods in web form

A panel is `<app folder>/web-mods/<name>/panel.tsx`: a React component that
imports only `react`, `dispatch` (the core's data and `call`) and
`@dispatch/ui` (the shadcn kit). The Rust side watches the folder (300 ms) and
emits `mods://changed`; the webview fetches the source, compiles it with
sucrase (TypeScript + JSX, a few ms), loads it as a module from a blob URL
(the CSP allows `blob:` scripts, no `eval`), and re-mounts it. A file that does
not compile keeps the last good panel and shows the error above it.
