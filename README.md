# dispatch-app (phase 8 spike)

Throwaway code that proves the foundations of Dispatch's native app: GPUI, a
client of the core, JavaScript mods with live reload, and a terminal pane. The
answers are in [`docs/decision.md`](docs/decision.md); phase 9 starts clean.

Never run against `~/.dispatch`: every script here sets `DISPATCH_CORE_HOME`
under `/tmp` and `DISPATCH_SESSION=app-spike`.

License: FSL-1.1-ALv2, as today's desktop app.
