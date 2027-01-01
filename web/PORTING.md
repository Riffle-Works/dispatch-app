# Porting a panel

How to move one of the GPUI mods (`defaults/mods/<name>/`) into the new window,
so lanes can run in parallel without touching the shell. The Overseer
(`src/panels/overseer`, with `comingin` and `goingout`) and the Board
(`src/panels/board`) are the reference: copy their shape.

## The rule: one folder, nothing else

A panel is a folder in `web/src/panels/<name>/`, named like the GPUI mod:

```text
web/src/panels/<name>/
  meta.ts        what the shell needs to know (required)
  Panel.tsx      the default-exported component (required, its own chunk)
  bench.ts       interactions to time (optional, see Budgets)
  *.tsx, *.ts    anything else the panel uses, private to it
```

The shell finds it (`import.meta.glob`), puts it in the sidebar, gives it a
`⌘<n>` key, lazy-loads it and preloads it once the window is up. **Don't edit
anything outside your folder.** The only exception is a shared component two
panels need: put it in `src/components/` in its own commit, and say so in the
PR. If you think the shell needs a change, ask the shell's owner instead of
making it.

```ts
// meta.ts
import { CalendarIcon } from 'lucide-react';
import type { PanelMeta } from '@/shell/registry';

export const meta: PanelMeta = {
  name: 'week',                         // = the folder's name
  title: 'My week',
  icon: CalendarIcon,
  place: 'main',                        // 'right' is the column beside the Overseer
  nav: { section: 'main', order: 30 },  // leave out to keep it off the sidebar
  // Optional: a count beside it in the sidebar, from the core's state (a pure,
  // cheap selector), and the attention dot when it means "waits on you".
  count: (s) => s.lists.tasks?.length,
  attention: false,
};
```

A `Slot.tsx` beside `meta.ts` (default export, `{ active }`) puts the panel
at the sidebar's very top, above the pins, drawn by the panel itself: Coming
in's row, the oldest few that wait on you, and All. A slotted panel is never
a pin and never in More.

Sections: `main` is the unlabeled top group, kept to the few daily views
(Overseer, Issues, My week); `⌘1…` opens them in order. Everything else goes
in `more`, a labeled section that stays closed until opened; a panel there
still shows at the top while its `attention` count is up or it is open. Any
other name makes a new labeled section (`SECTIONS` in
`src/shell/registry.ts`), so prefer `more`. A panel without `nav` still opens
from ⌘K (which lists every panel) and from `show(name)`.

**New kinds of panel.** Dispatch is replacing Linear, so expect panels the
GPUI app never had: Inbox, My issues, Cycles, Views, Triage, Roadmap. Each
is the same folder, with nothing changed in the shell, for example:

| Panel | `nav` | `count` |
| --- | --- | --- |
| `inbox` | `{ section: 'main', order: 5 }` | unread, `attention: true` |
| `my-issues` | `{ section: 'main', order: 15 }` | |
| `triage` | `{ section: 'more', order: 15 }` | waiting, `attention: true` |
| `cycles` | `{ section: 'more', order: 35 }` | |
| `views` | `{ section: 'more', order: 45 }` | |

A detail page (an issue, a cycle, a view) isn't a separate route: it's the
panel opened with arguments, `show('task', { project, id })`, read with
`usePanelArgs`. Panels link to each other the same way.

```tsx
// Panel.tsx
import { PanelHeader } from '@/shell/layout';
import { useFrame } from '@/shell/frame';

export default function Week() {
  const frame = useFrame();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="My week">{/* actions */}</PanelHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">{/* content */}</div>
    </div>
  );
}
```

`inset` leaves room for the traffic lights when the sidebar is hidden.
Always pass `frame.sidebarHidden`.

## Data

Everything the core streams is already in a store. Read it, don't fetch it:

| Need | Use |
| --- | --- |
| Tasks, projects, runs | `useTasks()`, `useProjects()`, `useRuns()` |
| Any snapshot list (`terminals`, `sessions`, `channels`, `claims`, `docs`, `memory`, `teammates`) | `useList('sessions')` |
| The Overseer (conversation, lines, Needs you items) | `useOverseer()` |
| Core connection state | `useCoreState()` |
| A slice, re-rendering only when it changes | `useCore((s) => ...)` |
| A core method | `call('task.set', {...})`, typed from the schema (`src/core/methods.gen.ts`); `pnpm gen:types` after the schema changes |
| React to events (refresh data the snapshot lacks) | `useCoreEvent(['message.', 'run.'], (e) => ...)` |
| A run's log | `invoke('run_log', {run})`, then `onRunLog((run) => ...)` for new entries |
| Terminal output | `invoke('terminal_attach', {params: {terminal, cols, rows}})`, then listen to `terminal://output` (base64 `data`) and `terminal://closed`; input and resizing go through `invoke('terminal_call', {attach, method, params})`; `terminal_detach` on unmount. Drawn by `panels/terminal/TerminalView.tsx` (libghostty). |
| Open another panel, with arguments | `show('board', { project, task })` from `@/shell/nav`; read your own with `usePanelArgs<Args>('<name>')`. This is GPUI's `panel.show {mod, args}` and `args()`. |
| Settings | `invoke('settings_get')` / `invoke('settings_set', {path, value})` (app-core's rules) |
| Per-viewer UI state (a collapsed group, a filter) | `localStorage`, keyed `<name>.<thing>`, read in a `useState` initializer, always in `try` |

Data that isn't in the snapshot (an inbox, a thread, a file): call once on
mount, keep the result in state, and refresh on the events that change it.
Show the last data while refreshing. **Never show a spinner for local data.**

The GPUI mod's logic (filters, grouping, ordering, words) moves as is. Plain
JS helpers (`graph/layout.js`, `graph/model.js`) can be copied in unchanged.

## Components

Use the kit, never a hand-rolled control. Everything is re-exported from
`@/shell/panel-kit` (which is also what panel files in the app folder get as
`@dispatch/ui`):

- **Structure:** `PanelHeader`, `ScrollArea`, `Separator`, `Sheet` (a peek over the panel), `Tabs`, `Empty` (the one empty state: a single muted line).
- **Rows:** `ListRow` (with `className="h-8 px-2"`), `GroupHeader` (`state` when the group is one of the four in `work-state`), `LabelPill`, `Pill`, `StatusGlyph`, `PriorityGlyph`, `labelColor`.
- **Columns:** each starts at the same place on every row. In `trailing`, give each thing a `RowCell` with a width and draw it empty where a row has none; for cells of any width, `Columns` and `ColumnsRow`. `scripts/columns.mjs` checks every list.
- **Controls:** `Button` (`size="xs"` / `"sm"`, `variant="ghost"` for quiet actions), `IconButton` (header actions, with a `Tooltip`), `Select` (its trigger is the pill; `size="sm"` in headers), `ToggleGroup`, `InputGroup` (search fields), `DropdownMenu`, `Checkbox`, `Kbd`.
- **AI:** `PromptBar` (any composer), `ToolChip`, `ShimmerLabel` (working/thinking), `Markdown` (lazy-loaded).

If the kit lacks something, add a shadcn component to `src/ui/` (its own
commit). Base UI primitives only, no new UI libraries.

## Design references

Dispatch replaces Linear for Wyat's team, so the bar is Linear's density and
polish. Before drawing a panel, look at the reference screens below and copy
their structure (what's on screen, how dense, where actions live), using our
kit and tokens.

These come from **Mobbin**. Its connector (`search_screens`,
`search_flows`) wasn't available in the session that wrote this guide, so
the `mobbin_url` column is still empty. A lane whose session has the
connector: run the search, put the URLs of the screens you used in this table
in your PR, and cite them in the PR description.

| Panel | Look at (Mobbin search) | `mobbin_url` |
| --- | --- | --- |
| Shell: sidebar | Linear web: sidebar, workspace switcher | |
| ⌘K palette | Linear web: command menu | |
| `board` (list) | Linear web: issue list, grouped by status, display options | |
| `board` (columns) | Linear web: board view | |
| `task` | Linear web: issue detail, sub-issues, activity, properties | |
| `inbox`, `comingin` | Linear web: inbox; Height, Superhuman: triage lists | |
| `overseer` | Linear web: Linear Agent / Ask Linear chat; Claude, ChatGPT: chat with tool calls | |
| `goingout`, `run` | Linear web: issue with linked PR; Vercel, GitHub: deployments, checks | |
| `cycles`, `week`, `allocation` | Linear web: cycles, cycle graph; Height: workload | |
| `projects`, `timeline` | Linear web: projects list, project page, roadmap timeline | |
| `views` | Linear web: custom views, filters | |
| `settings`, `customize*` | Linear web: settings, preferences, appearance | [general](https://mobbin.com/screens/fea37c46-ab06-4d46-86c7-333ffb0db455), [notifications](https://mobbin.com/screens/fbb07294-5214-4769-97e0-f2bd9f8cb36a), [pulse](https://mobbin.com/screens/f5906fed-ff32-4d80-b48d-063c19d2b844) (settings is its own area, with "Back to app") |
| `threads`, `team` | Linear web: project updates, comments; Slack: threads | |
| `docs` | Linear web: documents; Notion: page | |
| `graph` | Linear web: project dependencies | |
| `sessions`, `terminal` | Warp, Vercel: logs and terminal screens | |

## Spacing scale (dense, Linear-style)

| Thing | Size | Class |
| --- | --- | --- |
| Base unit | 4 px | |
| Gutter inside a column | 8 px | `px-2` (lists: `px-1.5` around rows that pad themselves) |
| Panel header | 36 px | `PanelHeader` (`h-9`) |
| Nav row, section heading | 28 px | `h-7` |
| List row | 32 px | `ListRow className="h-8 px-2"` |
| Group header | 28 px | `GroupHeader` |
| Controls | 28 px (24 px small) | `size="sm"` / `size="xs"` |
| Pills in rows | 20 px | `LabelPill className="h-5 text-[11px]"` |
| Body text | 13 px | default |
| Secondary text, meta | 12 px / 11 px | `text-[12px]` / `text-[11px]`, `text-muted-foreground font-book` |
| Section headings | 11 px, medium, muted | `text-[11px] font-medium text-muted-foreground` |
| Titles | 15–16 px semibold, only in sheets and empty pages | |
| Sidebar | 200 px (176–320) | the shell's |
| Side columns | 288 px left, 256 px right | the shell's |
| Reading width (prose, chat) | max 720 px, centered | `max-w-[720px] mx-auto px-4` |
| Radius | 6 px controls, 8 px cards, 10 px the panel | |

**Minimal:**
- Hairlines only between columns and under a header that content scrolls under. No boxes around sections, no card around a list.
- Section headings are small and muted. Drop a label wherever the content says it already.
- Counts go next to headings, not in badges. Hide a count of 0.
- Show an empty section as one line (`<Empty>`), or not at all when nothing would be lost.
- Show actions on hover or in the header, not on every row.

## Budgets

A panel is done when it meets all of these, measured on this Intel Mac:

| Budget | How to measure |
| --- | --- |
| Cold start to an interactive window: **under 1 s** | `python3 web/scripts/measure.py web <app>` prints `interactive at`. The window is hidden until the first frame with data, so this is when you see it. Your panel must not make the start-up chunk bigger: import it only from your folder. |
| Every click or key: **work under 16 ms** (one frame) | `DISPATCH_BENCH=interact` prints each action's `work` (handlers + render + layout) and `frame` (click to the next frame). Add your panel's interactions in `bench.ts` (below). |
| Switching to your panel: instant | The shell preloads every panel's chunk after start; `open <name>` in the bench. Don't load data on mount if it's in the store. |
| Scrolling a long list: **60 fps** | Virtualize every list that can pass ~100 rows (`@tanstack/react-virtual`; see the Board). `DISPATCH_BENCH=scroll-list` shows how to measure. |
| No layout shift | Fixed row heights, `tabular-nums` for numbers. Use a lazy fallback the size of what replaces it, or `null`. |

Where the shell stands (2026-12-06, release build, Intel Mac at load
average 16–40 from other builds; quiet-machine numbers will be lower):

| Budget | Now | Notes |
| --- | --- | --- |
| Interactive window | 2.7 s (GPUI's window: 3.1 s at the same load) | Of which loading WebKit's frameworks is 1.45 s (macOS defers them until the webview is made), the webview 0.33 s, the script 0.32 s, the snapshot 0.15 s, the first render 0.4 s. |
| Idle CPU | 0.2% (GPUI: 2.4%) | Nothing animates and nothing polls faster than 300 ms. |
| Work per click | 3–5 ms sidebar; 14–37 ms switching views or layouts, opening a task | Over budget. Views and the Board's layouts stay mounted (`<Activity>`), so the cost is showing a hidden tree. Profile before adding to it. |
| Scroll, 1,000 tasks | columns 60 fps; full-width list 41 fps | Rows are memoized; what remains is painting full-width rows. |

```ts
// bench.ts: run 10 times after your panel is shown
import type { BenchAction } from '@/shell/bench';

export const actions: BenchAction[] = [
  { name: 'open first item', run: () => document.querySelector<HTMLElement>('[data-slot="list-row"]')!.click() },
];
```

To keep under budget:
- Derive with `useMemo` keyed on the store's lists. They keep their identity until an event changes them.
- Put a filter input's query through `useDeferredValue`.
- `lazy()` anything heavy (editors, charts, markdown).

## Verify and hand in

1. `cd web && pnpm install && npx tsc --noEmit -p tsconfig.json && pnpm build`.
2. Run against a scratch core, never your real one:
   ```sh
   export DISPATCH_CORE_HOME=/private/tmp/dwx/core DISPATCH_SESSION=spike \
     DISPATCH_CORE_BIN=~/Applications/Dispatch.app/Contents/MacOS/dispatch-core
   web/scripts/seed.py --perf 1000 --overseer   # projects, terminals, 1,000 tasks, a fake-agent conversation
   cd web && pnpm dev &                         # the page, with hot reload
   cd web/src-tauri && cargo build && ./target/debug/dispatch-app
   ```
   `seed.py` talks to the core directly (`dispatch-core call`), refuses a
   `DISPATCH_CORE_HOME` outside `/private/tmp`, and never calls a model. Seed
   the data your panel shows (messages, runs, docs) the same way.
3. Take screenshots with `web/scripts/shot.sh <name> docs/shots/<name>` (light and dark). Look at them next to the GPUI mod's (`tools/dev.sh shot`) and check nothing the mod showed is missing.
4. Run `DISPATCH_BENCH=interact` (with `DISPATCH_TIMING=1`) and paste the line for your panel's actions into the PR.
5. In the PR: screenshots, the bench numbers, and anything from the GPUI mod you left out and why.

## A panel as a file (the person's, not ours)

The person's agent can replace any panel, or add one, with
`<app folder>/panels/<name>/panel.tsx`. It may import only `react`,
`dispatch` (the hooks above) and `@dispatch/ui` (the kit). The window compiles
it in place and reloads it on save; a broken file keeps the last good version.
`web/examples/review-queue/panel.tsx` is an example. Shipped panels don't use
this path; they live in `src/panels/`. Know its limit: a Tailwind class used
only in a file panel has no CSS, so file panels stick to the kit's components
and `style={}`.

## The remaining mods

The GPUI mods, by lane. Each lane owns its folders and nothing else. Sizes:
S is half a day or less, M is 1–2 days, L is 3+ days.

| Lane | Panels | Size | Notes |
| --- | --- | --- | --- |
| 1 | `task`, `run` | M, L | Run logs: `run_log`/`onRunLog`. Diffs: a lazy diff view. |
| 2 | `sessions`, `terminal` | S, M | The host already streams terminals (`terminal_attach`). Drawn by libghostty (`ghostty-web`). |
| 3 | `week`, `allocation`, `timeline` | M, M, M | |
| 4 | `projects`, `graph` | M, L | `graph/layout.js` and `model.js` copy over as is; draw with SVG. |
| 5 | `threads`, `team`, `docs` | M, M, M | The inbox isn't in the snapshot: call it, then refresh on `message.` events. |
| 6 | `settings`, `hub` | M, S | `settings_get`/`settings_set`. Hub: `crates/dispatch-app/src/hub.rs` has no GPUI and can move to the host when this lane needs it (ask). |
| 7 | `customize`, `customize-files`, `customize-live`, `customize-look`, `customize-nav` | M, S, S, M, S | Customize now edits `panels/<name>/panel.tsx` files and the `appearance`/theme tokens. |

Already in the shell: `sidebar` (the rail), `statusbar` (the rail's footer:
core status, update, appearance), `overseer`, `comingin`, `goingout`,
`board`. `topbar`'s search becomes a ⌘K command palette in the shell.
