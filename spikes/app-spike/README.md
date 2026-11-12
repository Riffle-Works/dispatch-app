# The phase 8 app spike

The code behind [`docs/decision.md`](../../docs/decision.md), kept as it was
built: its own Cargo workspace, its own copy of the schema it was written
against (core `11dd57d`), and the scripts that measured it. Nothing in the app
depends on it.

```sh
cd spikes/app-spike && cargo build --release -p dispatch-app -p stub-core
```
