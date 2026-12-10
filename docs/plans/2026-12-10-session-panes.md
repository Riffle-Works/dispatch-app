# Session panes: Claude Code's workspace inside a Dispatch session

Goal (Wyat): "we need all features of claude: terminal running, app view (browser), ios sim, side chat,
background tasks". Each is a pane beside a session's transcript that opens, closes and resizes.

## Audit (2026-12-10, app eff0d9d / core b60ed0f)

- **Sessions rows open nothing (1.0.9).** Live sessions on Wyat's machine are `kind: agent`,
  `client: claude-code|claude-ai`, joined over MCP, with `terminal: null`. `SessionRow` set `onClick`
  only for terminal sessions, so those rows had no handler, no `tabIndex` and no Return. Only the two
  ended Overseer terminals (in the collapsed Ended group) could open.
- **No session view.** A run has `panels/run`; a terminal has `panels/terminal`; an MCP-attached session
  had nothing. PR 1 adds `panels/session`, the host for every pane below.
- **Terminal.** `panels/terminal/XTerm.tsx` already attaches to core PTYs (`terminal.attach` over its
  own connection, `terminal://output`). `terminal.run` with no command starts the user's shell, `cwd`
  settable, names unique among live terminals (`[A-Za-z0-9._-]{1,64}`).
- **Agents' transcripts.** The core never stores an MCP session's transcript path; hooks receive
  `session_id` + `transcript_path` (`mcp hook <client> <event>`), and the session's name is a hash of
  the key. Side chat and background tasks need the core to keep both.
- **App → core tools.** No mechanism lets the core forward a call to the app. Agent-driven browser
  needs one (the webview lives in the app).
- **Simulator.** `xcrun simctl` is present; `idb` + `idb_companion` are installed here
  (`~/.local/bin/idb`), so taps can be real. Without idb, say so and offer screenshots + openurl only.

## Shape

One `SessionPanes` dock on the right of the session page (and the run page): a tab strip of open panes,
a `ResizeEdge` (width kept per viewer in `frame.panes.width`), each pane toggled from the header and
remembered per session. Only shadcn + `ui/ai` components; dense, slim, like the minimal UI (#28).

## PRs, in order

1. **Fix: every Sessions row opens something** (app). `openTarget()` in `sessions/model.ts` (run →
   run page, terminal → terminal, else → `session` page); the session page shows facts, follow-ups,
   a box that writes to the agent (`message.send`), and "Open a shell here" (`terminal.run` in its
   folder, named `<session>.shell.<n>`). Test: `sessions/model.test.mjs`.
2. **Dock + Terminal pane** (app). The dock; Terminal pane = the session's own terminal (if any) plus
   its `<session>.shell.<n>` shells as tabs, `+` makes one, closing kills it. Check font (JetBrains
   Mono), theme colours, scrollback, fit on resize, ⌘C/⌘V.
3. **Simulator pane** (core + app). Core `sim.list/boot/shutdown/install/launch/openurl/screenshot/
   tap/swipe/type` over `simctl` and `idb`, MCP tools `sim_*` for Claude Code/Codex runs. App pane
   polls `sim.screenshot` (~4 fps while visible), clicks → `sim.tap` in device points.
4. **Background tasks pane** (core + app). Core: `mcp hook` records `transcript_path`; PreToolUse/
   PostToolUse for `Bash` with `run_in_background` and `Task`/`Agent` file tasks on the session
   (`session.tasks`, event `session.task`), output read from the tool's output file, `session.taskStop`
   kills the pid. `mcp install` adds the hooks. App pane: list, live status, output, Stop.
5. **Side chat pane** (core + app). Core `sidechat.send {session, text}` runs
   `claude -p --resume <id> --fork-session --output-format stream-json` the first time and resumes the
   fork after; never writes to the session. Codex: `codex exec resume` equivalent or a transcript copy as
   context. App pane uses `ui/ai` conversation parts.
6. **Browser pane** (core + app). Core: a provider relay (`provider.register {methods}`; the core
   forwards `browser.*` calls to the app's connection and returns its answer) and MCP tools
   `browser_navigate/read/screenshot/click/type/tabs`. App: Tauri child webview (`unstable` multiwebview)
   laid over the pane's rect; address bar, back, forward, reload, tabs; read/click by injected JS,
   screenshot by `WKWebView takeSnapshot`.

Checks per PR: `pnpm build`, `node --test`, `cargo test --workspace` (app); `just check` (core);
before/after screenshots against a scratch core (`DISPATCH_CORE_HOME`/`DISPATCH_APP_HOME` under
`/private/tmp`, own `DISPATCH_SESSION`, own ports).
