# Changes the app needs from the core

Found while building phase 9 against `dispatch-core` `main` (`496af81`). None is
blocking: the app works around each one, and each workaround is named here so it
can go when the core changes.

## The event apply rules

The schema's `x-events[].apply` is prose, so the app's `RULES` table
(`crates/model/src/mirror.rs`) restates it by hand. `crates/model/tests/follows_the_core.rs`
follows a real core through random changes and compares the result with a fresh
snapshot; it found two places where the prose and the snapshot disagree.

1. **`project.removed` drops more than the project.** A fresh snapshot no longer
   lists the project's tasks, claims, docs or memory, but no `task.removed`,
   `claim.released`, `doc.removed` or memory event is sent for them, and the
   apply text says only "Remove the project whose `id` matches from `projects`".
   The app drops every element whose `project` is that id. Either send the
   events or say so in the apply text.
2. **`claim.granted`'s `claim` has no `project`.** The snapshot's claims carry
   `project`; the event carries it beside the claim (`{project, claim}`). The
   apply text ("Put `claim` in `claims`") gives an element without it. The app
   adds it. Putting `project` inside the event's `claim` would make the text
   true.

Better still (the phase 8 decision's suggestion): give each rule as data
(`{op: "upsert" | "remove" | ..., list, key}`) so a client applies new events
without a rebuild.

## Starting a core

3. **No command only starts a core.** `core status` reports and does not start
   one; `project list` starts one as a side effect, which is what the app runs.
   A `core start` (start if none runs, then print the status) would say what is
   meant.

## The run view (2026-11-12)

The run view (`defaults/mods/run`) reads `run.get` (through the snapshot's
`runs`), `run.log` with its `run.entry` notifications, the attention items
whose `run` is the run, and two methods the core added for it (dispatch-core
`48ef769`):

4. **`run.diff {run}`**: the run's changes, file by file with hunks, for the
   "Changes" section. Done. A finished run whose worktree is gone should
   still answer from its landed commit; the view says why when it does not.
5. **`run.message {run, text}`** (an operator method): the box at the foot
   of the run view. Done. The log's `person` entries (`sending <id>: <text>`,
   then `delivered <id>`) show as "You" lines marked sending, then
   delivered. Entries carrying the id and the text as fields, rather than in
   the text, would spare the app parsing them.
