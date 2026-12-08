# Property controls (app lane U0)

Linear's property pickers, for every issue view: the list (U1), the issue
page (U3), the new-issue dialog (U4), bulk edit (U6). Import from
`@/ui/properties`.

| Control | Value | Options from |
| --- | --- | --- |
| `StatusPicker` | status string | `statuses` (the project's), else Linear's default workflow |
| `PriorityPicker` | `none`/`urgent`/`high`/`medium`/`low` | fixed |
| `AssigneePicker` | address or `null` | `people` (C1's directory), else everyone tasks name plus teammates |
| `LabelPicker` | `string[]` | `labels` (D1's registry), else every label in use; `onCreate` for new ones |
| `EstimatePicker` | points or `null` | `scale`: fibonacci, linear, exponential, tshirt |
| `DatePicker` | `YYYY-MM-DD` or `null` | quick dates, typed dates (`fri`, `3d`, `dec 20`), a month |
| `ProjectPicker` | project id | `projects`, else registered projects |
| `MilestonePicker` | milestone task id or `null` | `milestones`, else the project's `kind: milestone` tasks |
| `CyclePicker` | cycle id or `null` | `cycles` (H1); none until then |

Every picker takes `variant`: `chip` (24px pill: compose, bulk bar), `row`
(full-width quiet row: the issue page's rail) or `icon` (the mark alone: a
list row's cell), and `open`/`onOpenChange` so the keyboard layer (U5) can
open it with its key (`PROPERTY_KEYS`: S, P, A, L, ⇧E, ⇧D, ⇧P, ⇧M, ⇧C).

Inside a menu: type to filter, ↑↓ and ⏎, or a digit picks the option
numbered with it while the search is empty (Priority: `0` none, `1` urgent …).
Labels toggle and stay open.

`PropertyContextMenu` is a row's right-click menu: a submenu per property,
built with `statusSection`, `prioritySection`, `assigneeSection`,
`labelsSection`, `estimateSection` and `recordSection`, plus your own
`actions`. `Keycaps`, `KeyHint` and `matchesKeys` print and match shortcuts.

The data rules (option lists, the fallbacks, date parsing, estimate scales)
are in `model.ts`, with no imports; `node --test web/src/ui/properties/model.test.mjs`.

`gallery/` is a dev-only page with every control, for screenshots
(`docs/shots/properties/`): with `pnpm dev` running, open
`http://localhost:5179/src/ui/properties/gallery/index.html?theme=dark&open=labels`.
It isn't in the app's bundle.
