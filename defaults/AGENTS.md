# Changing Dispatch's window

This folder is Dispatch's interface, as files. Everything you see in the window
is a **mod**: a small JavaScript program in its own folder that draws one panel
and calls commands. A **layout** file says which mods sit where. You can change
any of it, and the window picks up a save at once.

dispatch-app writes this guide on every start. Do not edit it; it is replaced.

## What ships

The window opens on the **Overseer** (`mods/overseer`): you tell it what you
want, it plans, makes tasks and sends agents, and it flags you down when
something needs you. Its panel is the conversation, a box that sends to it
(Enter), and **Needs you**: each thing waiting on you (an agent's tool
approval, a question, a run ready to merge or one that failed, a teammate
leaving) with a button per answer. A new flag also rings `sounds.blocked`
and shows a toast. Beside it is what is happening: the board (or a task or a
terminal) over the sessions. Other shipped layouts: `wide` and `classic`
(the board first, sessions on the left).

## The folder

```text
AGENTS.md               this guide (replaced on every start)
dispatch.d.ts           the `dispatch` module mods import, typed
gpui-kit.d.ts           every element, style and event a mod can use, typed
keys.json               your keys, laid over shipped/keys.json
settings.json           your settings, laid over shipped/settings.json
layouts/<name>.json     your layouts
mods/<name>/main.js     your mods
shipped/                what the app ships: replaced on every start, do not edit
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
    list.child(div().text_size(px(11)).text_color(tok.text3).child(`Waiting on you: ${waiting.length}`));
    for (const s of waiting) {
      list.child(
        h_flex()
          .id(`blocked-${s.id}`)
          .gap(px(8))
          .px(px(6))
          .py(px(4))
          .rounded(px(4))
          .cursor_pointer()
          .hover((el) => el.bg(tok.surface2))
          .on_click(() => run("session.open", { id: s.id }))
          .child(div().size(px(8)).rounded(px(4)).bg(t.tones.warning.tone))
          .child(div().text_color(tok.text).child(s.label ?? s.id))
          .child(div().text_color(tok.text3).child(s.waitingOn ?? "")),
      );
    }
    return list.bg(tok.surface).text_color(tok.text);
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
  "theme": "dark",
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
- **Colours come from `theme()`**: `tokens` by role (`bg`, `bgSide`, `surface`,
  `surface2`, `surface3`, `border`, `text`, `text2`, `text3`, `accent`,
  `accentInk`, …) and `tones` (`danger`, `warning`, `success`, `info`, `muted`,
  `neutral`, `accent`, each with `tone`, `ink`, `soft` and `line`).
  `theme().status[word]` names the tone of a status word (`blocked` is
  `warning`, `working` is `info`, `done` is `neutral`). Never write a hex colour
  in a mod, and never show a status by colour alone: keep its word too. The
  purple accent is never a status.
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
- **Clicking from a shell**: put `Mark.new("id")` (from `dispatch`) inside an
  element with `.relative()`, and `dispatch-app click id` clicks its middle,
  as a pointer would. `dispatch-app type` then types into a box it focused.
- **Keep a mod small.** A few hundred lines at most. Past that, something it
  needs is missing from `dispatch` (say so), or it is two mods.

Mods are trusted code with the person's access to the core, including team
content. Read a mod before you install one, as you would a shell script. A mod
cannot run programs or change `core.*` settings: `settings.set` changes only
`layout`, `zoom`, `font.*` and `sounds.*`.

## Layouts

```json
{ "theme": "dark", "root": { "row": [ { "mod": "sessions", "width": 300 }, { "stack": ["board", "task"] } ] } }
```

A node is a `row` or `column` of nodes, a `mod`, or a `stack` (several mods in
one place, one shown at a time; `panel.show` picks which, and a mod no place
holds is shown in the first stack). Any node may give `width` or `height` in
points, or `grow`, its share of what is left (default 1). `theme` is `dark`,
`light`, or `{"base": "dark", "tokens": {"accent": "#ff6600"}}`.

## Keys and settings

`keys.json` maps a key, or keys separated by spaces, to a command:

```json
{ "cmd-k": "zoom.in", "g b": { "command": "panel.show", "args": { "mod": "board" } }, "cmd-1": null }
```

`null` unbinds a shipped key. Keys holding cmd work everywhere; other keys only
when no text field or terminal has focus. `settings.json` holds only what you
changed from `shipped/settings.json`: `layout`, `zoom`, `font.ui`, `font.mono`,
`font.size`, `sounds.on`, `sounds.blocked` (a macOS sound's name, played when a
session starts waiting on you or the Overseer flags something) and `core.bin` (a core program to use first,
which only you can set, by editing the file).
