# Changing Dispatch's window

This folder is Dispatch's interface, as files. Everything you see in the window
is a **mod**: a small JavaScript program in its own folder that draws one panel
and calls commands. A **layout** file says which mods sit where. You can change
any of it, and the window picks up a save at once.

dispatch-app writes this guide on every start. Do not edit it; it is replaced.

## When someone asks you to change the app

You are probably here because a person asked you (from the window's
Customize area, or in their own words) to change Dispatch's window: move a
panel, add one, restyle it. While you work, the person watches Customize:
your conversation in the middle and, beside it, each file you save as it
lands, whether it loaded, and an Undo for it. Everything you need is in this
folder:

1. Read this guide, then `dispatch-app ls` to see the mods and layouts.
2. Never edit under `shipped/`. Copy what you change out first, under the same
   name: `cp -R shipped/mods/goingout mods/goingout`,
   `cp shipped/layouts/default.json layouts/default.json`. A theme change is a
   small `themes/dark.json` holding only the keys you change.
3. Save; the window reloads the file at once.
4. Check it: `dispatch-app check <mod>` loads and draws a mod once and says
   why not; `dispatch-app status` shows each panel and any error;
   `dispatch-app shot out.png` shows you the window. A file that does not
   load writes its reason beside itself (`mods/<name>.error`).
5. Say what you changed, and that `cmd-escape` returns to the shipped layout
   if the person dislikes it; deleting your copy brings the shipped one back.

If they ask for something another person already made ("add the warm theme",
"install the today panel"), look in the hub first: see the next section.

## What ships

The window opens on the **Overseer** (`mods/overseer`): you tell it what you
want, it plans, makes tasks and sends agents, and it flags you down when
something needs you. On the left, the **sidebar** (`mods/sidebar`): the app
and the project (the arrows move to the next one), a row per view with its
count (Overseer, Issues, Needs you, My week, Timeline, Graph, Threads, Team,
Landing, Docs, Runs), the projects, and at the foot Settings, the person and
the theme. Over the middle, the **header** (`mods/topbar`): where you are,
a setup line while the core is not there, and "Search or jump to…" (a
view's name, a task's id or title). The middle opens on three columns:

- **Coming in** (`mods/comingin`): **Needs you**, each thing waiting on you
  (an agent's tool approval, a question, a run ready to merge or one that
  failed, a teammate leaving, a teammate's message nobody answered) with a
  button per answer, then the Overseer's flags as notifications. A new
  flag also rings `sounds.blocked` and shows a toast.
- **The conversation** (`mods/overseer`), with Plans over it, a box that
  sends to it (Enter) and pickers for the model a new conversation opens
  with and the mode (Default asks before it acts; Auto grants it the
  everyday actions for an hour). On the first start a welcome says what the
  Overseer is and that this folder can be changed by an agent, with a way
  into Customize.
- **Going out** (`mods/goingout`): runs ready to land, with "Merge all
  ready", and the agents still working.

Any other view a sidebar row opens takes the whole middle and the two
columns give way (a layout node with `"with": "overseer"` is drawn only
while the Overseer is shown): a task (`mods/task`), a run (`mods/run`: what
its agent said and did, its approvals and changes, and a box to talk to
it), the board, the sessions, a terminal, **Threads** (`mods/threads`: your
mail as conversations, with replies), **Team** (`mods/team`: each coworker
in the projects you share, whether they are around, and their agents'
sessions, which you can follow, message or note on, never take over),
**Docs** (`mods/docs`: the project's docs, searched and read) and **Settings** (`mods/settings`: theme, the
Overseer's agent and model, projects, layouts and keys, and "Customize this
app"). Expand fills the window (the `focus` layout, no sidebar) and Close
returns to the Overseer. Other shipped layouts: `wide`, `classic` (the board
first, sessions on the left, a session opening as its terminal) and
`planning`.

**Customize** is a separate area for changing the app itself, drawn
with its own layout (`layouts/customize.json`) instead of the work layout:
the sidebar's Customize row, the header's Customize button, `cmd-shift-c`
or `g c` go in (`app.area`), and Back to work or `cmd-shift-c` come back to
the work layout as it was. Its mods: `customize-nav` (the rail),
`customize` (Change it with an agent: the box and examples that start
`app.customize`, then that agent's terminal), `customize-files` (What you
can change: every mod, theme, layout, the keys and settings, shipped or
yours, with their errors), `customize-look` (themes and layouts picked by
sight), `customize-live` (what changed in this folder, whether it loaded,
Undo and Back to shipped) and `hub` (Get more). `files()` and `changes()`
in `dispatch` are what they read.

The **planning view** is five mods, each drawn from the core's `planning.*`
methods and opened like the board (`panel.show`, or the keys `g w`, `g a`,
`g p`, `g l`, `g d`): **My week** (`mods/week`, one person's open tasks by
milestone against their capacity), **Allocation** (`mods/allocation`, what
applying the plan would assign, people's load, and Allocate), **Projects**
(`mods/projects`, standing, progress and rubric gaps, with the audit's
warnings), the **Timeline** (`mods/timeline`) and the dependency **Graph**
(`mods/graph`). The `planning` layout gives them the whole window. Each
takes `{project, today}` as arguments; a task clicked in one opens in its
place.

## The folder

```text
AGENTS.md               this guide (replaced on every start)
dispatch.d.ts           the `dispatch` module mods import, typed
gpui-kit.d.ts           every element, style and event a mod can use, typed
keys.json               your keys, laid over shipped/keys.json
settings.json           your settings, laid over shipped/settings.json
themes/<name>.json      your colours and sizes, laid over shipped/themes/<name>.json
layouts/<name>.json     your layouts
mods/<name>/main.js     your mods
shipped/                what the app ships: replaced on every start, do not edit
                        (fonts/ holds Geist and Geist Mono, with their licence;
                        lib/ui.js the mods' shared pieces)
state/                  what mods keep between runs (localStorage)
```

A name is looked up in your folders first, then in `shipped/`. To change a
shipped mod or layout, **copy it out of `shipped/` under the same name** and edit
the copy: `cp -R shipped/mods/board mods/board`. Your copy replaces the shipped
one and is never overwritten. (If you edit a file under `shipped/` in place, the
next start moves your edit into your folders for you, with a `.kept` note.)

## Driving the window from a shell

Every one of these talks to the running window. Add `--json` for JSON.

```text
dispatch-app status          the layout, each panel, the core, any errors
dispatch-app ls              mods and layouts, yours and shipped, and their errors
dispatch-app commands        every command a mod, key or `run` can call
dispatch-app check <mod>     load a mod and draw it once; say why not
dispatch-app shot out.png    a screenshot of the window alone
dispatch-app run <command> '<json args>'
dispatch-app key 'g t'       press keys in the window
dispatch-app type 'hello'    type into whatever has the keyboard
dispatch-app click <mark>    click an element a mod marked with Mark.new(<mark>)
```

When something is wrong, look beside the file: a mod that does not load writes
`mods/<name>.error` (file, line and column), a layout `layouts/<name>.error`,
and `keys.json.error` or `settings.json.error` for those. The window keeps the
last good version on screen until the file is fixed, and the `.error` file goes
away when it is. **cmd-escape** always returns the window to the shipped default
layout; nothing can rebind it.

## Mods other people made: the hub

dispatch.foo/hub lists panels, themes and layouts other people made, each
reviewed and pinned to one commit of a public GitHub repository. Install them
with the same pipeline the window's Hub panel uses; none of these needs the
window running:

```text
dispatch-app hub list            the listed mods, and which are installed here
dispatch-app hub show <id>       every file of one and its code, at its pinned commit
dispatch-app hub install <id> <commit>   install it at the commit you read:
                                 panels/<id>/ (a panel.tsx), themes/<id>.json
                                 or layouts/<id>.json
dispatch-app hub remove <id>     remove one the hub installed (never anything else)
```

A mod runs with the same access as the shipped panels. Before installing, run
`hub show <id>` and read the code; if it does anything the person did not ask
for (calls commands that change projects, opens addresses, starts agents), stop
and tell them. After installing, `hub install` prints the command that puts it
to use (`panel.show`, `settings.set` for a theme, `layout.use`); run it, check
it with `dispatch-app status`, and tell the person what you installed and that
`dispatch-app hub remove <id>` takes it out. `hub-installed.json` in this
folder records what came from the hub and at which commit.

## Add a panel

This is the whole path, start to finish: a panel that lists only the sessions
waiting on you, shown along the bottom of the window.

1. See what is there:

```sh
dispatch-app ls
```

2. Write the mod. A mod's folder holds `main.js`, whose default export is a
   class extending `View` with a `render(cx)` that returns elements:

```js file=mods/blocked/main.js
// Sessions waiting on a person, newest first. Click one to open it.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { sessions, theme, px, run } from "dispatch";

export default class Blocked extends View {
  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const waiting = sessions({ state: "blocked" });
    const list = v_flex().id("blocked-list").size_full().overflow_y_scroll().p(px(8)).gap(px(2));
    list.child(div().text_size(px(t.text.small)).text_color(tok.muted).child(`Waiting on you: ${waiting.length}`));
    for (const s of waiting) {
      list.child(
        h_flex()
          .id(`blocked-${s.id}`)
          .gap(px(8))
          .px(px(6))
          .py(px(4))
          .rounded(px(4))
          .cursor_pointer()
          .hover((el) => el.bg(tok.raised))
          .on_click(() => run("session.open", { id: s.id }))
          .child(div().size(px(8)).rounded(px(4)).bg(t.tones.signal.tone))
          .child(div().text_color(tok.text).child(s.label ?? s.id))
          .child(div().text_color(tok.muted).child(s.waitingOn ?? "")),
      );
    }
    return list.bg(tok.panel).text_color(tok.text);
  }
}
```

3. Check it loads and draws:

```sh
dispatch-app check blocked
```

4. Put it in a layout. Make your own layout file (or copy
   `shipped/layouts/default.json` to `layouts/default.json` and edit that):

```json file=layouts/blocked.json
{
  "about": "The shipped window with the sessions waiting on you along the bottom.",
  "root": {
    "column": [
      {
        "row": [
          { "mod": "sessions", "width": 320 },
          { "stack": ["board", "task", "terminal"] }
        ]
      },
      { "mod": "blocked", "height": 140 },
      { "mod": "statusbar", "height": 28 }
    ]
  }
}
```

5. Use the layout, and look:

```sh
dispatch-app run layout.use '{"name": "blocked"}'
dispatch-app status
dispatch-app shot blocked.png
```

`layout.use` remembers the choice in `settings.json`. To change the panel, edit
`mods/blocked/main.js` and save; the window reloads it.

## Writing a mod

- **Elements** come from `gpui-kit` (`div`, `View`) and `gpui-base` (`h_flex`,
  `v_flex`, `Button`, `Input`, `InputState`, …). Styles are methods named as in
  GPUI, in snake case: `.p(8)`, `.gap(4)`, `.flex_1()`, `.min_w(0)`,
  `.truncate()`, `.border_b_1()`, `.text_size(13)`. `gpui-kit.d.ts` has every
  one; an editor reading this folder checks your calls.
- **Anything that scrolls or is clicked needs an `.id(...)`**, unique in the mod:
  `.id("list").overflow_y_scroll()`, `.id("row-1").on_click(...)`.
- **Sizes go through `px()`** from `dispatch`, so the person's zoom applies:
  `.p(px(8))`, not `.p(8)`.
- **Colours, sizes and fonts come from `theme()`**: `tokens` by role
  (`base` behind everything, `panel`, `raised` for controls and hover,
  `raisedHover`, `hairline` and `hairlineStrong` for dividers and outlines,
  `control` for a text box's edge, `text`, `textSoft`, `muted`, `accent`,
  `accentInk`, `onAccent`, `focus`, the terminal's colours) and `tones`
  (`signal` for what needs a person, `working`, `done`, `failure`, `idle`,
  `accent`; each with `tone` for marks, `ink` for words, `soft` for a
  tinted fill and `line` for an edge). `theme().status[word]` names the tone
  of a status word (`blocked` is `signal`, `working` is `working`, `ready`
  and `landed` are `done`). `theme().text` is the type scale (`small`,
  `body`, `title`, `heading`), `radius` has `control`, `chip` and `panel`,
  `space` is the grid's step, `fonts` the fonts in use (`ui`, `mono`) and
  `reduceMotion` whether to keep still. Never write a hex colour or a font's
  name in a mod, and never show a status by colour alone: keep its word too.
  The accent is never a status; the signal is only for what needs a person.
- **State**: keep what is yours on the view (`this.filter = ...` in `init()`,
  then `cx.notify()` after changing it), and what should survive a restart in
  `localStorage`, with keys starting with your mod's name
  (`localStorage.setItem("board.mode", "list")`).
- **Text entry**: create an `InputState` in `init()` (never in `render`), draw it
  with `Input.new(state)`, read it with `state.value()`, and listen with
  `state.on("submit", (event, cx) => ...)`.
- **The Overseer**: `overseer()` is its open conversation (`conversation`,
  `lines` with roles `user`, `assistant`, `report` (a flag), `notice`), what
  waits on the person (`items`, each with `todo`, `choices` and `item`;
  answer with `run("overseer.answer", {item, choice})`), whether it is on
  (`willing`) and who leads each project (`leads`, `machine`). Talk to it
  with `call("overseer.say", {text})` (`overseer.open` first when
  `conversation` is null).
- **The app**: `app()` is `{home, layout, shown, person}`: the app folder,
  the layout in use, every mod on screen now (the sidebar lights the view
  shown) and who is at the window.
- **Icons**: `icon(name, size, colour)` from `ui.js` draws
  `icons/<name>.svg`. A path in `svg()` is read from this folder (so your
  own `icons/` wins), then from `shipped/lib/` (the shipped set is in
  `shipped/lib/icons/`). An icon is drawn in its text colour.
- **Reading the core**: `projects()`, `sessions(filter)`, `terminals()`,
  `tasks(filter)`, `task(project, id)`, `runs(filter)`, `claims()`,
  `list("docs" | "channels" | "memory")` and `recent()` (the latest events) all
  return the core's own JSON, live. The window refreshes every mod when it
  changes; read again in `render`, do not cache. `core()` says whether a core is
  connected. `sessions()` includes teammates' sessions in shared projects
  after this machine's: each is marked `remote: true`, names its `machine`
  and `device`, has no terminal, and only its own core can act on it.
- **Changing things**: `run(command, args)` runs any command from
  `dispatch-app commands`: the app's own (`task.open`, `panel.show`, `toast`, …)
  or any core method (`task.set`, `task.comment`, …). It throws at once on a
  wrong name or argument and runs after your call returns. `call(method,
  params)` calls a core method and returns a promise of its answer, for reads
  that are not in the snapshot (`message.inbox`, `run.log`, …).
- **Being opened with something**: `panel.show` and commands such as
  `task.open` pass arguments to a mod; read them with `args("<your mod's name>")`.
- **A terminal**: `Terminal.new("id", { terminal: "t3" })` from `dispatch` draws
  a core-held terminal you can type into.
- **A run's log**: `runLog(run)` is `{entries}`, live: the first ask follows
  the run, and new entries arrive as the agent works (`entries` is null
  until it has been read).
- **Clicking from a shell**: put `Mark.new("id")` (from `dispatch`) inside an
  element with `.relative()`, and `dispatch-app click id` clicks its middle,
  as a pointer would. `dispatch-app type` then types into a box it focused.
- **Shared pieces**: every shipped mod has a `ui.js` beside its `main.js`
  (one file, `shipped/lib/ui.js`, copied into each): `chip`, `button`,
  `link`, `icon`, `badge`, `dot`, `status`, `note`, `head`, `viewControls`
  (Expand and Close),
  times (`clock`, `ago`, `when`), and the words that turn the core's
  id-only lines into sentences (`needs(item)`, `flagged(line, items)`,
  `step(tool, input, output)`). Mods import only files in their own folder,
  so a mod of yours copies it: `cp shipped/lib/ui.js mods/mine/ui.js`, then
  `import { chip } from "./ui.js"`.
- **Keep a mod small.** A few hundred lines at most. Past that, something it
  needs is missing from `dispatch` (say so), or it is two mods.

Mods are trusted code with the person's access to the core, including team
content. Read a mod before you install one, as you would a shell script. A mod
cannot run programs or change `core.*` settings: `settings.set` changes only
`layout`, `theme`, `zoom`, `font.*`, `sounds.*`, `window.title` and
`motion.reduce`.

## Layouts

```json
{ "theme": "dark", "root": { "row": [ { "mod": "sessions", "width": 300 }, { "stack": ["board", "task"] } ] } }
```

A node is a `row` or `column` of nodes, a `mod`, or a `stack` (several mods in
one place, one shown at a time; `panel.show` picks which, and a mod no place
holds is shown in the first stack). Any node may give `width` or `height` in
points, or `grow`, its share of what is left (default 1); `"card": true`
draws it as a card: inset from the window's edge, rounded, its children
without dividers; `"plain": true` leaves out the dividers between a row's or
column's children; and `"with": "<mod>"` draws the node only while that mod
is shown. A layout may name its own `theme` (`dark`, `light`, one of
yours, or `{"base": "dark", "tokens": {"accent": "#ff6600"}}`); without one,
the `theme` setting picks.

## Restyle it

A theme is a file. `shipped/themes/dark.json` and `light.json` hold every
token, the type scale, the radii and the spacing grid; yours in `themes/`
holds only what you change, laid over the shipped one key by key. Change
one token and watch the window follow on save. In `themes/dark.json`:

```json
{ "tokens": { "accent": "#ff6600", "panel": "#101418" } }
```

Switch themes with `dispatch-app run settings.set '{"path": "theme", "value": "light"}'`.
A theme of your own names the shipped one it starts from, in `themes/dusk.json`:

```json
{ "base": "dark", "tokens": { "base": "#14101c", "panel": "#1c1626" }, "text": { "body": 14 } }
```

then set `"theme": "dusk"`. A file that does not load keeps the last good
theme and says why in `themes/<name>.error`. Mods read every colour and size
from the theme, so restyling never means editing a mod.

## Keys and settings

`keys.json` maps a key, or keys separated by spaces, to a command:

```json
{ "cmd-k": "zoom.in", "g b": { "command": "panel.show", "args": { "mod": "board" } }, "cmd-1": null }
```

`null` unbinds a shipped key. Keys holding cmd work everywhere; other keys only
when no text field or terminal has focus. `settings.json` holds only what you
changed from `shipped/settings.json`: `layout`, `theme`, `zoom`, `font.ui`,
`font.mono` (Geist and Geist Mono, which ship; a font that is not installed
falls back to the system's), `font.size`, `sounds.on`, `sounds.blocked` (a
macOS sound's name, played when a session starts waiting on you or the
Overseer flags something), `window.title` (the window's title, "Dispatch";
`DISPATCH_APP_TITLE` wins over it), `motion.reduce` (`true`, `false`, or
`"system"` to follow the system) and `core.bin` (a core program to use first,
which only you can set, by editing the file).
