# Commands

Generated from the app's command table and the core's schema by `just generate`. Mods call these with `run(name, args)`, keys bind them in `keys.json`, and `dispatch-app run <name> [json]` runs one from a shell.

## The app's commands

| Command | Arguments | Does |
| --- | --- | --- |
| `app.area` | `area?`: string | Go into Customize, the area for changing this app, or back to work. Without `area`, switch between the two. |
| `app.addProject` |  | Choose a folder and add it to the core as a project. |
| `app.customize` | `prompt`: string, `agent?`: string | Ask your coding agent to change this app: start it in a terminal in the app folder with your words, and show the terminal. |
| `app.quit` |  | Close the window. The core keeps running. |
| `app.revert` | `kind`: string, `name?`: string | Put the shipped file back: move your copy of a mod, theme, layout, keys.json or settings.json aside (kept under state/reverted/; `app.undo` brings it back). |
| `app.undo` | `change`: integer | Undo a change Customize saw in the app folder: put each file back as it was before. |
| `hub.install` | `id`: string, `commit?`: string | Install a mod from the hub at the commit it is pinned to; the Hub panel shows its code first. |
| `hub.preview` | `id`: string | Download a hub mod and show every file of it in the Hub panel, without installing it. |
| `hub.refresh` |  | Read the hub's list of mods again. |
| `hub.remove` | `id`: string | Remove a mod the hub installed. |
| `browser.open` | `url`: string | Open an https address in the person's browser, such as a sign-in page. |
| `clipboard.copy` | `text`: string | Put text on the clipboard. |
| `core.retry` |  | Look for a core now instead of in a few seconds. |
| `layout.reset` |  | Go back to the default layout. Bound to cmd-escape, which nothing can rebind. |
| `layout.use` | `name`: string | Arrange the window by another layout file. |
| `mod.reload` | `name`: string | Load a mod again from its files. |
| `panel.back` |  | Show the panel shown before the current one, in the same place. |
| `panel.show` | `mod`: string, `args?`: object | Show a mod where the layout keeps it, with arguments the mod reads through `args()`. |
| `run.open` | `run`: string | Open a run's view: what its agent said and did, its approvals and its diff. |
| `session.open` | `id`: string | Open a session: its run's view when an agent run holds it and the layout has the run view, else its terminal. |
| `settings.set` | `path`: string, `value?`: any | Change one setting in your settings.json: layout, theme, zoom, font.*, sounds.*, window.title or motion.reduce, never core.*. |
| `task.open` | `project`: string, `id`: string | Open a task's page. |
| `terminal.open` | `terminal`: string, `mod?`: string | Show a terminal in the terminal pane and attach to it. |
| `toast` | `title`: string, `body?`: string, `level?`: string | Show a short notice in the corner of the window. |
| `update.check` |  | Look for a newer Dispatch now; the app also looks when it opens and every few hours. |
| `update.install` |  | Download the newer Dispatch, check that Dispatch signed it, replace this app with it, restart the core on it and reopen the window. Running agents keep running. |
| `zoom.in` |  | Make everything bigger. |
| `zoom.out` |  | Make everything smaller. |
| `zoom.reset` |  | Go back to the shipped zoom. |

## The core's methods

| Command | Arguments | Does |
| --- | --- | --- |
| `audit.list` | `project`: string, `actor?`: string, `sinceMs?`: integer, `untilMs?`: integer, `limit?`: integer | Every change in a project, newest first, filtered by actor and time. |
| `automation.approve` | `project`: string, `automation`: string, `fingerprint`: string | Approve an automation as it stands, so its trigger fires it on this machine with its grants. Every automation waits on this, wherever it was written, `automation.set` included. It takes the `fingerprint` you were shown (`automation.get`): if it changed since, nothing is approved. |
| `automation.get` | `project`: string, `automation`: string | One automation, by id or name, with its latest firings. |
| `automation.history` | `project`: string, `automation?`: string, `limit?`: integer | Each firing, newest first: why it fired, what it changed, what it asked you, what it planned in a dry run, and what it cost. |
| `automation.list` | `project`: string | The automations of a project: Overseer turns a schedule or an event starts. |
| `automation.remove` | `project`: string, `automation`: string | Remove an automation. Its history stays. |
| `automation.run` | `project`: string, `automation`: string, `dryRun?`: boolean, `wait?`: boolean, `timeoutMs?`: integer, `fingerprint?`: string | Fire an automation now, enabled or not, once this machine approved it as it stands (with `fingerprint`: only the version you were shown). With `dryRun`, its turn's actions are recorded as planned and none is taken; the call then holds until the turn is over (`wait`) and answers with what it planned. |
| `automation.set` | `project`: string, `id?`: string, `template?`: string, `name?`: string, `trigger?`: any, `instructions?`: string, `grants?`: array, `enabled?`: boolean, `maxPerHour?`: integer, `fingerprint?`: string | Make an automation, or change one named by `id` (its id or name). |
| `automation.templates` |  | The built-in automations (Autopilot) that `automation.set` takes as `template`. |
| `browser.act` | `action`: any, `url?`: string, `ref?`: string, `text?`: string, `submit?`: boolean, `dy?`: integer | Use the browser your person sees in your session's Browser pane: open a page, read it, click, type, scroll, take a screenshot, or see its console. |
| `browser.answer` | `ask`: string, `page?`: object, `error?`: string | For the app: the page after a taken ask, or why it did not work. |
| `browser.take` | `ask`: string | For the app: take what an agent asked of its browser. Only the first to ask gets it. |
| `channel.join` | `channel`: string, `member?`: string | Join a channel, creating it if it is new. |
| `channel.leave` | `channel`: string, `member?`: string | Leave a channel. |
| `channel.list` |  | List channels and their members. |
| `chat.continue` | `chat`: string, `fork?`: boolean | Carry on a past Claude Code chat in a terminal, in the folder it worked in. |
| `chat.forget` | `chat`: string | Take an imported chat out of Dispatch. Claude Code still has it. |
| `chat.import` | `chats`: array | Bring past Claude Code chats into Dispatch, to read and carry on here. |
| `chat.imported` |  | The Claude Code chats brought into Dispatch, the latest first. |
| `chat.read` | `chat`: string, `limit?`: integer | What was said in a past Claude Code chat: its last messages, without tool calls. |
| `chat.search` | `query?`: string, `limit?`: integer, `folder?`: string, `mine?`: boolean | Find your past Claude Code chats on this machine by what was said in them, from any app. With no query, the latest ones. |
| `cloud.add` | `target`: string, `host?`: string, `name?`: string, `signIns?`: array, `claudeToken?`: string, `workspace?`: string, `waitSeconds?`: integer, `teams?`: array, `approval?`: string | Set up a machine for runs: your own box over SSH, or a service in your Railway account. |
| `cloud.check` |  | What this machine has for setting up a cloud machine: the hosts in your SSH config, whether the Railway CLI is signed in, and which agent sign-ins could be copied. |
| `cloud.clone` | `url`: string, `name`: string | Clone a repo once into this core's clones folder, for a shared project's copy; `GH_TOKEN` signs in to GitHub when set. |
| `cloud.join` | `machine`: string, `teams`: array, `approval?`: string | Join one of your machines to the teams you name, so runs started `--on` it reach those shared projects. It is given this core's way to each team's host and an invite from here. An agent asks you first through a gate. |
| `cloud.place` | `machine`: string, `project`: string, `task?`: string | The id of a machine's copy of one of your shared projects, made when missing: it clones the repo and links the project. The machine must be in the project's team already (`cloud join`); a project only on this machine is refused with the command that shares it. |
| `collection.list` | `project`: string, `kind`: string | List the live items of one collection in a project. |
| `comment.add` | `project`: string, `task`: string, `body`: string, `replyTo?`: string | Comment on a task, or reply to a comment (the reply joins its root's thread). |
| `comment.delete` | `project`: string, `id`: string | Delete your comment. Its replies stay, under an empty root. |
| `comment.edit` | `project`: string, `id`: string, `body`: string | Change your comment's text. The log keeps what it said before. |
| `comment.list` | `project`: string, `task`: string | A task's comments as threads: roots oldest first, each with its replies. |
| `comment.resolve` | `project`: string, `id`: string, `resolved?`: boolean | Resolve a thread at its root comment, or reopen it with `resolved: false`. |
| `connection.answer` | `connection`: string, `choice`: string | Answer a teammate's ask to reach an agent here: `allow` or `deny`. |
| `connection.end` | `connection`: string | End a conversation you allowed: the next message asks again. |
| `connection.list` | `team?`: string, `state?`: any, `limit?`: integer | Who on your teams connected to agents on this machine, newest first: what was decided, by whom (you, the Overseer, the setting or a limit) and why. Kept 90 days. |
| `connection.policy` | `team?`: string, `mode?`: any, `rules?`: string | Choose what happens when a teammate, or their agent, connects to an agent on this machine, or read the choice for each team. |
| `connector.list` | `project`: string | Every MCP server an agent on the project could get, and whether its runs and its Overseer do. |
| `connector.set` | `project`: string, `name`: string, `runs?`: boolean, `overseer?`: boolean | Turn an MCP server on or off for the project's runs, its Overseer, or both. |
| `container.get` | `project`: string, `id`: string | A project's or initiative's status, lead, members, update schedule and health. |
| `container.set` | `project`: string, `id`: string, `status?`: string, `lead?`: string, `members?`: array, `updateEveryDays?`: integer | Set a project's or initiative's status, lead, members or update schedule. |
| `core.auth` | `token`: string | Act as the operator from now on, on this connection. |
| `core.status` |  | Show what is running and since when. |
| `core.stop` |  | Stop the core. |
| `cycle.advance` | `project`: string | Bring the project's cycles up to today now, as the daily timer does: make the current and upcoming cycles, close those that ended and move their unfinished tasks into the next. |
| `cycle.assign` | `project`: string, `task`: string, `cycle?`: any | Put a task in a cycle (by number, or `current` or `next`), or take it out with no cycle. Sets the task's `cycle` field to the cycle's number. |
| `cycle.current` | `project`: string | The cycle that holds today, or null. |
| `cycle.get` | `project`: string, `cycle`: any | One cycle (by number, id, or `current`, `next` or `previous`) with its tasks' ids. Null when there is no such cycle. |
| `cycle.list` | `project`: string, `closed?`: boolean | The project's cycles in order, each with its days, whether it is past, current or upcoming, and how many of its tasks are started and completed. |
| `cycle.set` | `project`: string, `cycle`: any, `name?`: string, `description?`: string | Name or describe a cycle (an empty text clears it). |
| `cycle.stats` | `project`: string, `cycle`: any | A cycle's burn-up: for each day so far, its scope and how many of its tasks were started and completed (in tasks and estimate points), from the project's history. |
| `discord.disconnect` |  | Stop the built-in Discord gateway and forget its token and settings. |
| `discord.reload` |  | Start the built-in Discord gateway again from its settings. |
| `discord.status` |  | Where the built-in Discord gateway stands. |
| `doc.attach` | `project`: string, `doc`: string, `file`: string, `author?`: string, `cid?`: string | Attach an image to a doc; refer to it in the body as `![alt](asset:<name>)`. |
| `doc.create` | `project`: string, `title`: string, `body`: string, `slug?`: string, `scope?`: string, `links?`: array, `parent?`: string, `author?`: string, `cid?`: string | Create a doc. Team docs travel with the project; personal ones stay here. |
| `doc.decide` | `project`: string, `doc`: string, `proposal`: string, `approve`: boolean, `reason?`: string, `cid?`: string | Approve or reject a proposed edit. Approving merges it over the current head. |
| `doc.delete` | `project`: string, `doc`: string, `cid?`: string | Delete a doc. Only a person can; its id and slugs are never reused. |
| `doc.diff` | `project`: string, `doc`: string, `from?`: string, `to?`: string | What changed between two revisions of a doc: the one before the head and the head by default. |
| `doc.edit` | `project`: string, `doc`: string, `ops`: array, `base?`: integer, `author?`: string, `cid?`: string | Edit a doc's sections: replace, insert or append, all or none. |
| `doc.get` | `project`: string, `doc`: string, `section?`: string, `rev?`: string | Read a doc, one section of it (`slug#anchor` or --section), or an older revision. |
| `doc.link` | `project`: string, `doc`: string, `target`: string, `rel?`: any, `remove?`: boolean, `replace?`: boolean, `author?`: string, `cid?`: string | Link a doc to a task (as its spec, a plan, or context), a doc or a memory entry. |
| `doc.list` | `project`: string, `task?`: string, `scope?`: string, `status?`: string, `includeArchived?`: boolean | List docs, team and personal. Archived ones only with --include-archived. |
| `doc.move` | `project`: string, `doc`: string, `parent?`: string, `before?`: string, `author?`: string, `cid?`: string | Put a doc under another doc (or at the top), before a sibling or last. |
| `doc.prompt` | `project`: string, `task`: string, `tools?`: boolean | The `## Docs` section of a task's prompt: the docs it and its parents link. |
| `doc.publish` | `project`: string, `doc`: string, `path`: string, `cid?`: string | Make a task that writes an accepted doc into the repository at a path. |
| `doc.rename` | `project`: string, `doc`: string, `slug`: string, `cid?`: string | Give a doc a new slug. The old one keeps resolving and is never reused. |
| `doc.revert` | `project`: string, `doc`: string, `rev`: integer, `author?`: string, `cid?`: string | Make an older revision's title and body the doc's head, as a new revision. |
| `doc.review` | `project`: string, `doc`: string, `cid?`: string | Mark a doc's head reviewed: its agent text has been read by a person. |
| `doc.save` | `project`: string, `doc`: string, `body`: string, `base`: integer, `title?`: string, `author?`: string, `cid?`: string | Save a doc's whole body against the revision you read. |
| `doc.search` | `project`: string, `query`: string, `includeArchived?`: boolean, `limit?`: integer | Search docs by words: titles count most, then headings, then text. |
| `doc.shareLinear` | `project`: string, `doc`: string | Share a team doc to Linear as a document on the Linear issue or project of a task it is linked to. Once per doc; later edits are not copied. |
| `doc.source.get` | `project`: string | Where a project's team docs live: the core, or a folder of a repo. |
| `doc.source.import` | `project`: string | Copy the core's team docs into the project's docs folder, pages into their parent's folder, keeping status and links. A file already there is left as it is; archived docs stay behind, and the core's copies are kept. |
| `doc.source.set` | `project`: string, `folder?`: string, `from?`: string | Keep a project's team docs as Markdown files in a folder of its repo, or of another project's repo; with no folder, the core keeps them again. |
| `doc.status` | `project`: string, `doc`: string, `status`: string, `cid?`: string | Accept, reopen, archive or restore a doc. Only a person can. |
| `doc.tree` | `project`: string, `scope?`: string, `includeArchived?`: boolean | List docs as a tree: each doc with its pages, in order. |
| `events.subscribe` | `snapshot?`: boolean | Follow every change: a snapshot now, then each event in order. |
| `favorite.add` | `kind`: string, `target?`: string, `project?`: string, `name?`: string, `folder?`: string | Favourite a task, project, view or doc, or make a folder. |
| `favorite.list` |  | Your favourites, folder by folder, in order. |
| `favorite.move` | `id`: string, `before?`: string, `after?`: string, `folder?`: string, `name?`: string | Reorder a favourite (before or after another; to the end with neither), move it into or out of a folder, or rename a folder. |
| `favorite.remove` | `id`: string | Remove a favourite. A folder's favourites move to the top. |
| `file.read` | `path`: string | Read a text file on this machine. |
| `file.write` | `path`: string, `text`: string | Write a text file on this machine. |
| `followup.add` | `title`: string, `body?`: string, `session?`: string, `run?`: string, `project?`: string, `task?`: string | File a follow-up: something your person must do themselves, such as a decision, an approval or a key only they have. Write it so it makes sense on its own, with no "the test above". An agent's own remaining steps never go here. It is tied to the session (and run) that filed it. |
| `followup.capture` | `text`: string, `session?`: string | File what a session's final message asks of its person: the list under a heading like "For you" or "You need to". Each is filed once per session. |
| `followup.done` | `id`: string | Mark a follow-up done. |
| `followup.list` | `session?`: string, `run?`: string, `states?`: array, `all?`: boolean | Your follow-ups, newest first: open and snoozed by default. A session sees only the ones it filed. |
| `followup.promote` | `id`: string, `project`: string, `status?`: string, `priority?`: string | Make a follow-up a task in a project. The follow-up is tied to the task and marked done. The person's alone: the Overseer creates tasks through `overseer.createTask`, which asks its person, then ties the follow-up with `followup.set`. |
| `followup.set` | `id`: string, `title?`: string, `body?`: string, `state?`: any, `snoozedUntilMs?`: integer, `project?`: string, `task?`: string | Change a follow-up: its title, body, state (`open`, `done`, `dropped`, `snoozed` with `snoozedUntilMs`) or task. |
| `gate.answer` | `gate`: string, `choice`: string, `body?`: string | Decide a gate: answer it with one of its choices. |
| `gate.ask` | `type`: any, `body`: string, `data`: object | Ask a person to decide something you cannot go on without. |
| `gate.get` | `gate`: string | Show a gate and its answer, once there is one. |
| `gateway.grant` | `gateway`: string, `session`: string | Give a gateway's name to one session. |
| `gateway.list` |  | List the gateways here and everyone each speaks for. |
| `gateway.register` | `gateway`: string, `names`: array | Say who the calling session's gateway speaks for. |
| `gateway.remove` | `gateway`: string | Take a gateway away, with its names and what they were allowed. Mail to them is refused from then on; what was already delivered stays where it is. Every `message.policy` entry for `ext:<gateway>/...` goes too, so whoever is given the name next wakes nobody until the operator allows it again. |
| `gateway.report` | `gateway`: string, `state`: any, `detail?`: string | Say how a gateway you hold stands with the far side it connects to. |
| `import.csv` | `project`: string, `file`: string, `dryRun?`: boolean | Bring a tracker's CSV export onto the board: Linear's, Jira's, or any file with a title column. Keys such as ENG-12 keep their numbers; people come by email or name, with labels, statuses, estimates, due dates and parents. Running it again makes nothing new. --dry-run reads the file and changes nothing. |
| `initiative.tree` | `project`: string, `id?`: string | Initiatives nested up to five levels, each with its projects and the progress of every task under it. |
| `integrate.connect` | `project`: string, `provider`: string, `token?`: string, `team?`: string, `repo?`: string, `statuses?`: object, `states?`: array, `people?`: object, `pushComments?`: boolean, `createLabels?`: boolean, `containers?`: boolean, `intervalSec?`: integer, `reviewPulls?`: boolean | Connect a project to Linear or GitHub Issues. |
| `integrate.disconnect` | `project`: string, `provider`: string, `import?`: boolean | Forget a project's connection, its token included. |
| `integrate.status` | `project`: string | How a project's sync is doing: its connections, last pass, conflicts, what could not be mapped, and any problem that stops it (such as a signed-out Linear sign-in). |
| `integrate.sync` | `project`: string, `provider`: string, `import?`: boolean | Run a sync pass now. Only the core the project names as its syncer may. |
| `label.apply` | `project`: string, `task`: string, `add?`: array, `remove?`: array | Add and remove labels on a task. A label from a single-select group replaces the group's other labels. |
| `label.archive` | `project`: string, `id`: string, `archived?`: boolean | Archive a label (or bring it back with `--archived false`). Tasks keep it. |
| `label.create` | `project`: string, `name`: string, `color?`: string, `description?`: string, `parent?`: string, `group?`: boolean, `exclusive?`: boolean, `id?`: string | Register a label, or a group of labels (`--group`; `--exclusive` lets a task carry only one of them). |
| `label.list` | `project`: string, `archived?`: boolean | The project's labels and groups, with how many tasks carry each, and the names tasks carry that are not registered. |
| `label.merge` | `project`: string, `from`: string, `into`: string | Merge one label into another: every task carrying `from` carries `into` instead, and `from` leaves the registry. |
| `label.set` | `project`: string, `id`: string, `name?`: string, `color?`: string, `description?`: string, `parent?`: string, `exclusive?`: boolean | Change a label's name, colour, description or group. A new name relabels every task that carries the old one. |
| `linear.capacity` | `project`: string, `limit?`: integer | How full the Linear workspace is: issues per team, the plan's limit, the room left, and what archiving closed issues would free. |
| `linear.comment` | `project`: string, `key`: string, `body`: string | Comment on a Linear issue. The comment names who it came from. |
| `linear.coverage` | `project`: string | What of the board is mirrored in Linear, and why each task that is not, is not. |
| `linear.cutover` | `project`: string, `dryRun?`: boolean | Move the project off Linear: import everything (people, labels, statuses, cycles, initiatives, every issue with its number, relations, links and comments), check nothing is left, then forget the connection so the board stops syncing. Tasks keep their links, so Linear keys and links still open them. --dry-run reads Linear and changes nothing. |
| `linear.export` | `project`: string, `ids?`: array, `scope?`: any, `limit?`: integer, `dryRun?`: boolean | Send tasks that are not in Linear yet: the ones named, or every one that qualifies. |
| `linear.import` | `project`: string, `dryRun?`: boolean | Bring the connected Linear team onto the board: people (by email), labels and groups, statuses, cycles, projects, milestones, initiatives, every issue with its number, relations, sub-issues, links and comments, and the team's documents as nested docs linked to their project's or initiative's task. Sends nothing; running it again makes nothing new. --dry-run reads Linear, changes nothing, and lists what would come over. |
| `linear.import.cancel` | `project`: string | Stop a project's Linear import at the end of its page. What was saved stays; importing again carries on from there. |
| `linear.import.status` | `project?`: string | Where each Linear import is: queued, reading, saving or pairing, done of total, errors, and a wait after Linear's rate limit or a network failure. |
| `linear.issue` | `project`: string, `key`: string | Read a Linear issue by key: its fields, comments and the states it can move to. |
| `linear.open` | `url`: string, `project?`: string | The task a pasted Linear link or key (`DIS-123`) names, in the projects you can read. Null when none has it. |
| `linear.search` | `project`: string, `query`: string | Search the connected Linear team's issues by text (at most 25). |
| `linear.signIn` | `key?`: string, `clientId?`: string, `redirectUri?`: string | Sign in to Linear as yourself: no API key needed. |
| `linear.signInFinish` | `url`: string | Finish a Linear OAuth sign-in with the address the browser landed on, when the sign-in could not finish by itself. |
| `linear.signOut` |  | Sign out of Linear here: forget your token and ask Linear to revoke it. |
| `linear.state` | `project`: string, `key`: string, `state`: string | Move a Linear issue to one of its team's workflow states, by name. |
| `linear.teams` |  | The Linear teams your sign-in can see, as `KEY  Name` lines: what `integrate connect --team` takes (a key, a name or an id). |
| `linear.watch` | `project`: string, `key`: string, `stop?`: boolean | Watch a Linear issue: each time a sync pass sees it change, you get a notice. --stop to stop. |
| `linear.whoami` |  | Who you are signed in to Linear as, if anyone, and whether a browser sign-in is still waiting. Never shows the token. |
| `link.clock` | `zone?`: string, `offsetSeconds`: integer | For the machine that set this one up: the time zone its person is in. |
| `link.file` | `project`: string, `name`: string, `data?`: string | For a core moving a project here: hold one of its attached files, or say whether it is held. |
| `link.handover` | `project`: string, `to`: string, `projectThere`: string, `leave?`: boolean | For a core taking a project over: move the project's home there. |
| `link.hello` | `project`: string, `after`: integer | For a linked core: the entries of a project's log after `after`, or a snapshot. |
| `link.log` | `project`: string, `entries?`: array | For a core moving a project here: take its log from before the move, newest first, and say how far back it goes. |
| `link.receive` | `project`: string, `name`: string, `path`: string, `version`: string, `snapshot?`: any, `config?`: string | For a core moving a project here: take it, with its whole board. Without the board, say whether it could be taken. |
| `link.submit` | `project`: string, `cid`: string, `actor`: string, `command`: any | For a linked core: sequence one of its changes to a project here. |
| `link.submitMany` | `changes`: array | For a linked core: `link.submit` for several changes, in order. |
| `machine.add` | `name`: string, `target?`: string, `command?`: array, `server?`: string, `install?`: boolean | Add one of your other machines, or a Dispatch server. |
| `machine.call` | `machine`: string, `method`: string, `params?`: any | Call a method on one of your other machines and return its answer. |
| `machine.list` |  | List your machines and whether each is reachable. |
| `machine.pace.get` |  | The thresholds that make this machine busy: load per core, swap growth (MB a minute) and free disk (MB), each where busy starts and the calm mark it must cross to end; which memory pressure counts; and whether it is judged at all. |
| `machine.pace.set` | `load?`: number, `loadCalm?`: number, `swap?`: integer, `swapCalm?`: integer, `disk?`: integer, `diskCalm?`: integer, `memory?`: string, `on?`: boolean, `off?`: boolean, `reset?`: boolean | Change the thresholds that make this machine busy; each one given replaces the stored one, and the next sample uses them. A busy mark given alone brings its calm mark at today's ratio. `off` stops judging, `on` starts again, `reset` goes back to the defaults. |
| `machine.remove` | `name`: string | Forget a machine. Refused while a project's home is on it. |
| `machine.status` |  | Whether this machine is too busy for more work (memory pressure, CPU load, swap growth, free disk), why, how many runs wait on it, and which cloud machines could take new runs. |
| `machine.terminals` |  | Every terminal on this machine and on your other machines, in one list. |
| `machine.whoami` |  | This core's machine id. |
| `memory.decide` | `project`: string, `proposal`: string, `approve`: boolean, `reason?`: string, `cid?`: string | Approve or reject a memory proposal. Only a person can. |
| `memory.export` | `project`: string, `dir`: string, `author?`: string | Write memory into an agent's memory folder: a file per entry and a MEMORY.md index. |
| `memory.forget` | `project`: string, `entry`: string, `reason`: string, `author?`: string, `cid?`: string | Retire a memory entry. A run's or agent's request for a team entry is proposed. |
| `memory.get` | `project?`: string, `entry`: string | Read one memory entry by `#handle` or id. |
| `memory.import` | `project`: string, `dir`: string, `author?`: string | Read an agent's memory folder into personal memory. Importing again changes nothing. |
| `memory.list` | `project?`: string, `scope?`: string, `all?`: boolean | List memory entries, active ones unless --all. |
| `memory.prompt` | `project`: string, `task`: string, `tools?`: boolean | The `## Memory` section of a task's prompt. |
| `memory.proposals` | `project`: string | List open memory proposals, which wait for a person. |
| `memory.save` | `project?`: string, `scope?`: string, `kind`: string, `title`: string, `body?`: string, `milestone?`: string, `appliesTo?`: array, `projectOnly?`: boolean, `pinned?`: boolean, `supersedes?`: string, `author?`: string, `cid?`: string | Save a lesson. |
| `memory.search` | `project?`: string, `query`: string, `scope?`: string, `kind?`: string, `includeStale?`: boolean, `limit?`: integer | Find memory by words; every word must appear. |
| `mention.backlinks` | `project`: string, `target`: string | Where a task, person or doc is mentioned in a project: task bodies, titles and comments. |
| `mention.parse` | `text`: string, `project?`: string | What a Markdown text mentions: people (`@handle`), tasks (`t-…`, `DIS-123`) and docs (`doc:<slug>`). Code mentions nothing. |
| `message.inbox` | `recipient?`: string, `state?`: array, `limit?`: integer, `markRead?`: boolean, `waitMs?`: integer | Read an inbox, newest first. With `waitMs` and nothing to return, the call is held until mail comes or the time is up: a program reads its mail in a loop of held calls, with no polling. |
| `message.markRead` | `message`: string | Mark a message you received read: handled, so `message.unread` and `message.inbox` stop counting it. Only your own delivery of it changes; one already read or answered stays as it is. |
| `message.policy` | `sender?`: string, `may?`: any, `remove?`: boolean | Say who may wake this core's sessions, or read the list. |
| `message.reply` | `message`: string, `body`: string, `choice?`: string, `data?`: any, `as?`: string | Reply to a message: to its sender, in its thread. A reply to a question or a handoff is its answer. Your own unread copy of it is marked read. |
| `message.send` | `to`: array, `body`: string, `kind?`: any, `replyTo?`: string, `data?`: any, `urgent?`: boolean, `blocking?`: boolean, `choices?`: array, `choice?`: string, `expiresAtMs?`: integer, `key?`: string, `as?`: string | Send a message to sessions, people or channels. |
| `message.thread` | `message`: string | Read a whole thread, oldest first. Only its participants may. |
| `message.unread` | `session?`: string | Count unread mail, and say who it is from. |
| `message.wait` | `message`: string, `timeoutMs?`: integer | Wait for the answer to a question or handoff you sent. |
| `message.wake` | `wake?`: any, `address?`: string | Say what may start a turn of a session's agent, or read the setting. |
| `milestone.approveTask` | `project`: string, `milestone`: string, `task`: string, `choice`: string, `updated?`: string | Answer for a task of a dispatched milestone that changed since you approved the dispatch through the Overseer: `approve` starts the version you were shown once its blockers are done; `skip` leaves it out. A task changed again waits on you again. |
| `milestone.dispatch` | `project`: string, `milestone`: string, `context?`: string, `mode?`: any, `tasks?`: array | Dispatch a whole milestone: start a run on every open task whose blockers are done, and queue the rest. |
| `milestone.land` | `project`: string, `milestone`: string | Land a finished milestone: open its one pull request from its branch into the default branch. |
| `milestone.progress` | `project`: string, `milestone`: string | Show a milestone's children: each one's wave and where it stands, and its dispatch: whether it was dispatched and which wave is running. |
| `milestone.stop` | `project`: string, `milestone`: string | Stop a milestone's dispatch: end the live runs it started, and drop the tasks still queued so they do not start. |
| `notification.archive` | `project`: string, `id`: string, `archived?`: boolean | Archive a notification, or bring it back with `archived: false`. |
| `notification.delete` | `project`: string, `id`: string | Delete a notification. Its cause never notifies you again. |
| `notification.deliver` |  | Hand your fresh notifications to the desktop and your phone, each once. |
| `notification.list` | `project?`: string, `kinds?`: array, `unread?`: boolean, `archived?`: boolean | Your inbox: assigned, mentioned, commented, status changes, due dates and reminders, newest first. |
| `notification.read` | `project`: string, `id`: string | Mark a notification read. |
| `notification.readAll` | `project?`: string | Mark every notification in your inbox read. |
| `notification.setSettings` | `kind`: any, `desktop?`: boolean, `phone?`: boolean | Choose where one kind of notification goes. |
| `notification.settings` |  | Where each kind of notification goes: the desktop, your phone, both or neither. |
| `notification.snooze` | `project`: string, `id`: string, `untilMs`: integer | Hide a notification until a time; it comes back unread then. |
| `notification.unread` | `project`: string, `id`: string | Mark a notification unread. |
| `overseer.act` | `kind`: string, `project`: string, `task?`: string, `assignee?`: string, `parts?`: array, `agent?`: string, `model?`: string, `context?`: string, `newTask?`: object, `plan?`: object, `dispatch?`: object, `edit?`: object, `run?`: string, `to?`: array, `body?`: string, `why?`: string, `paths?`: array, `folder?`: string, `name?`: string, `watch?`: object, `security?`: boolean, `on?`: string, `from?`: string, `milestone?`: string, `policy?`: object | Ask to requeue, reassign or split a task, dispatch a run on it, or create a task or plan. |
| `overseer.actions` |  | The actions the Overseer asked for, and what came of each. |
| `overseer.addProject` | `folder`: string, `name?`: string, `why?`: string | Add a folder on this machine as a project. |
| `overseer.answer` | `item?`: string, `choice`: string, `body?`: string | Answer something waiting on the person: a gate, a question, a run's pull request or failed checks, a run that failed, a teammate's departure. |
| `overseer.answerRequest` | `request`: string, `outcome`: string, `task?`: string, `why?`: string, `title?`: string, `body?`: string, `priority?`: string, `labels?`: array, `parent?`: string, `blockedBy?`: array, `writes?`: array, `dispatch?`: object | Answer a task request: `create` it (what was asked, with any changes you pass), point to the `existing` task that covers it, or `decline` it with `why`. The agent that asked gets the answer in the request's thread. |
| `overseer.ask` | `project?`: string, `scope?`: any, `text`: string, `wait?`: boolean, `timeoutMs?`: integer, `item?`: string | Ask another manager to do or answer something: what the Main Overseer calls to give a project or board container its work, and what every other manager calls to ask the one above it. Its words land in that manager's conversation (opened when there is none), its turn runs, and its reply comes back: held until then by default, else later as an `answer` line. |
| `overseer.attention` |  | What needs a person: open gates, tasks in review, and every item waiting on them with what to do and how to answer it. |
| `overseer.brief.get` |  | The morning brief: whether it comes and at what time, when the next one does, and the last one posted. It says what needs you, what failed or got stuck and what merged overnight, as a line in Main's conversation. The core writes it, so it costs nothing. |
| `overseer.brief.now` |  | Post a brief now, whatever the time and whether it is on. The morning's still comes. Answers no `brief` when there is nothing to say. |
| `overseer.brief.set` | `on?`: boolean, `at?`: string | Move the morning brief to another time, or turn it off or on. |
| `overseer.cap` | `usd?`: number | Warn once the Overseer has spent this much. Past it, it says so once in the conversation and keeps thinking; nothing stops it. |
| `overseer.care` |  | Look at this machine's sessions now, and report what is new: a session that stalled, waits on a person, or finished. Each is reported once. |
| `overseer.chain` | `scope`: any, `above?`: any | Record who a board container's manager answers to: `above`, or what the board says now. Managers escalate along what is recorded, never along task fields as edited since; with nothing recorded a milestone answers to its workspace, and a board project or initiative to Main. Yours alone to call. |
| `overseer.cleanWorktrees` | `project`: string, `paths`: array, `why?`: string | Clean up worktrees a `worktrees.clean` dry run listed: remove the ones whose work is done and delete build output in idle ones, by the same rules, never one with uncommitted or unpushed work. |
| `overseer.collisions` |  | Open tasks that declare paths a claim already writes. |
| `overseer.commandOutput` | `terminal`: string | What a command your person ran from a conversation has printed so far, while it runs or after. The Overseer reads only its own conversation's commands. |
| `overseer.commands` | `conversation?`: string | The commands your person ran from a conversation and how each stands, the latest 20. The Overseer sees its own conversation's. |
| `overseer.compacted` | `part?`: integer | What an Overseer's agent is told again once its context was compacted: its instructions, and where things stand. |
| `overseer.continue` | `conversation?`: string | Take up an ended conversation again: the next thing said resumes its agent's session where it left off. |
| `overseer.conversation` | `conversation?`: string | A conversation with the Overseer, line by line. |
| `overseer.conversations` | `project?`: string | Every conversation with the Overseer, oldest first, ended ones too; with `project`, those about it. |
| `overseer.cost` |  | What the Overseer has spent, per conversation and in all, and its cap. |
| `overseer.createPlan` | `project`: string, `milestone?`: object, `tasks`: array, `dispatch?`: object, `why?`: string | Create a milestone with its child tasks (as `plan.apply` does), and optionally dispatch runs on the first of them. |
| `overseer.createTask` | `project`: string, `title`: string, `body?`: string, `priority?`: string, `labels?`: array, `parent?`: string, `writes?`: array, `blockedBy?`: array, `dispatch?`: object, `why?`: string | Create a task, ready to work, and optionally dispatch a run on it. |
| `overseer.decide` | `tool`: string, `input?`: any, `stage`: string, `gate?`: string, `scratchpad?`: string | Decide a tool call the Overseer's agent wants to make. |
| `overseer.dismiss` | `conversation?`: string, `lines?`: array | Clear report lines from your notifications: those numbered in `lines`, or every one when it is empty. They stay in the conversation. |
| `overseer.dispatch` | `project`: string, `task`: string, `agent?`: string, `model?`: string, `context?`: string, `why?`: string | Dispatch a run on a task that exists. |
| `overseer.dispatchMilestone` | `project`: string, `milestone`: string, `context?`: string, `why?`: string | Dispatch a whole milestone (`milestone.dispatch`): start runs on its tasks whose blockers are done, and the rest wave by wave as their blockers land. |
| `overseer.editTask` | `project`: string, `task`: string, `edit`: object, `why?`: string | Change a task's fields: title, body, status, priority, labels, parent, blocked-by, writes, assignee. |
| `overseer.end` | `conversation?`: string | End a conversation. A turn running now is stopped, and the grants made in the conversation end with it. |
| `overseer.files` | `project`: string, `under?`: string | The files git tracks in a project (at most 500), optionally under one folder, so the Overseer can find what to read. |
| `overseer.finish` | `ok`: boolean, `error?`: string | Say the Overseer's turn is over. |
| `overseer.grant` | `kind`: string, `minutes`: integer, `conversation?`: string | Let the Overseer take one kind of action without asking, for a while. |
| `overseer.grants` |  | The grants in force. |
| `overseer.hello` |  | What a turn's host starts: the agent, what to say, and what is left of the cap. |
| `overseer.history` | `text?`: string, `from?`: integer, `skip?`: integer, `limit?`: integer | Search and read this conversation's own earlier messages, every one whole, however long ago. Look here before you say you do not remember something, and never guess it. |
| `overseer.lead` | `project`: string, `core?`: string, `previous?`: string | Name the core whose Overseer acts for everyone on a project. |
| `overseer.leads` |  | Who leads each project, and whom a server last named for its team. |
| `overseer.messageRun` | `project`: string, `run`: string, `body`: string, `why?`: string | Send a message into a run's session: its agent gets it as mail, labelled as sent by its person's Overseer. |
| `overseer.moveRun` | `project`: string, `run`: string, `to?`: string, `from?`: string, `why?`: string | Move a run to another of its person's machines, or bring one here, with its conversation, commits and uncommitted files. |
| `overseer.next` | `timeoutMs?`: integer | Wait, with the agent still running, for the conversation's next turn: its prompt, or none when the agent should stop. |
| `overseer.open` | `agent?`: string, `program?`: string, `model?`: string, `env?`: object, `project?`: string, `scope?`: any | Open a conversation with this machine's Overseer. |
| `overseer.projects` |  | This core's projects: name, id, folder, the team each is shared with and the core that leads it. Every tool's `project` takes the name or the id. |
| `overseer.report` | `entries?`: array, `agentSession?`: string, `costUsd?`: number, `tokens?`: integer, `contextWindow?`: integer, `compacted?`: boolean, `compactFailed?`: string, `unheard?`: boolean, `typing?`: string | Report what the Overseer's agent said and spent. |
| `overseer.reports` |  | What the Overseer has reported about this machine's sessions, the latest 100. |
| `overseer.requestTask` | `project`: string, `title`: string, `body`: string, `why?`: string, `parent?`: string, `priority?`: string, `labels?`: array, `blockedBy?`: array | Ask the Overseer for a task. You never create one yourself: the Overseer looks through the project's tasks, then creates it, points to a task that already covers it, or declines with why. |
| `overseer.requests` | `state?`: string | The task requests agents sent, and what came of each. `wanted` is the requester's own words, as data. |
| `overseer.retry` | `conversation?`: string | Try the Overseer's agent again after signing it in, or once it has usage again: clears `signedOut` and `outOfUsage` and starts the turn that waits, if any. Its agent's session resumes where it left off. |
| `overseer.revoke` | `kind`: string | Withdraw a grant: that action asks again. |
| `overseer.runCommand` | `conversation`: string, `command`: string, `cwd`: string | Run a command from an Overseer conversation in a terminal its person can type into. |
| `overseer.say` | `text`: string, `files?`: array, `conversation?`: string, `wait?`: boolean, `timeoutMs?`: integer | Say something to the Overseer. A turn starts at once, or after the one running now. |
| `overseer.sendAsPerson` | `project`: string, `to`: array, `body`: string, `why?`: string | Send mail or a channel message as its person. |
| `overseer.sendBack` | `project`: string, `run`: string, `why?`: string, `security?`: boolean | Send a run's agent back to fix something: for a run whose checks failed, or whose pull request is open or that is ready. Its session resumes with `why`, and what failed when its checks did; with `security`, every finding of its last security pass. Its new commits go through the checks again and update its pull request. |
| `overseer.status` |  | Whether this core's Overseer is on and willing to lead. |
| `overseer.stuck` |  | Claimed work whose holder stalled, ended or is blocked. |
| `overseer.willing` | `willing`: boolean | Say whether this core's Overseer is on and may lead. A core that is not willing is never named. |
| `person.get` | `project`: string, `who`: string | Find a person by any name they go by: handle, `@handle`, `human:<handle>`, email, GitHub login, Linear id, or `me`. |
| `person.invite` | `project`: string, `handle`: string, `name?`: string, `avatar?`: string, `email?`: string, `kind?`: string, `role?`: string, `github?`: string, `linear?`: string, `devices?`: array, `aliases?`: array, `hours?`: integer | Add a person to a project. In a team, also make the one-time link their first device joins with. |
| `person.list` | `project`: string | List a project's people: members and agents, with their names and ids. |
| `person.me` | `project?`: string, `id?`: string | Where you stand in a project: your person and role, if you are one of its people. A session sees the person it works for. |
| `person.remove` | `project`: string, `who`: string | Remove a person from a project, and each of their devices from its team. |
| `person.set` | `project`: string, `who`: string, `name?`: string, `avatar?`: string, `email?`: string, `kind?`: string, `role?`: string, `github?`: string, `linear?`: string, `devices?`: array, `aliases?`: array | Change a person's name, avatar, email, kind, logins, devices or aliases. An empty text clears a field. |
| `personal.merge` | `records`: array | Take personal records from another of your machines, keeping the later of each. |
| `personal.records` | `kinds?`: array | Your personal records on this machine, removals too: what another of your machines pulls. |
| `personal.sync` |  | Exchange personal views and favourites with your other machines that are up now. |
| `phone.list` |  | List paired phones and the link to the relay. |
| `phone.pair` | `name?`: string | Pair a phone: a QR code for the Dispatch app, good for ten minutes. |
| `phone.revoke` | `phone`: string | Unpair a phone. Its open sessions end at once; it must pair again. |
| `plan.apply` | `project`: string, `proposal`: any | Create a plan's milestone and tasks. |
| `planning.allocate` | `project`: string, `today?`: string | Apply the allocation now: assign each planned task to its project's lead, move a backlog task to ready, and comment why. |
| `planning.allocation` | `project`: string, `today?`: string | Who works on what: each active project's next milestone's unassigned tasks for its lead, why other projects get none, and each person's committed points against their capacity. |
| `planning.audit` | `project`: string, `today?`: string, `kind?`: string | The planning audit: every way the plan is weaker than it looks. Slipping dates, cycles, people past their capacity, chains of blocked work, dates past their milestone's, projects with no lead or an invalid next milestone, missing estimates and work in no milestone. |
| `planning.digest` | `project`: string, `today?`: string, `sinceMs?`: integer, `person?`: string | The daily digest: what changed since a day ago (created, completed, canceled, started, edited) and what is at risk now (milestones overdue, at risk, or due soon while failing the rubric, and projects whose allocation is blocked), with who should hear about each. |
| `planning.graph` | `project`: string, `root?`: string | The dependency graph: every task and container as a node, `parent` and `blockedBy` as edges, cycles among open work, and the layers open work can go in. |
| `planning.progress` | `project`: string, `id?`: string, `today?`: string | Progress, dates and standing of each initiative, project and milestone: tasks and points done and open, days left, on track or at risk and why, and each project's next milestone. |
| `planning.rubric` | `project`: string, `id?`: string, `today?`: string | Each milestone against the rubric: a target date, a "Done means" line in its body, a project lead and tasks. Allocation never skips past a milestone that fails it. |
| `planning.runs` | `project`: string, `limit?`: integer | The allocation runs applied on this machine, newest first: by hand or daily, each task given and each project's verdict. |
| `planning.settings` | `project`: string | The project's planning settings: capacity per person, watchers, the estimate scale and its options, the daily allocation and the thresholds. |
| `planning.timeline` | `project`: string, `today?`: string | The timeline: a window around today, a lane per open project grouped by initiative, a bar per milestone with a span per task, and banners for missing inputs. |
| `planning.week` | `project`: string, `person?`: string, `today?`: string | One person's week: their open tasks by milestone, in display order, which are due this week, what the allocation gave them lately, and their capacity. |
| `policy.get` | `scope?`: any | Per kind of decision, whether managers decide it, propose it for the person's yes, or ask the person; and where each mode comes from. |
| `policy.set` | `kind`: any, `mode`: any, `scope?`: any | Set whether managers decide, propose or ask a kind of decision, everywhere or for one workspace project. |
| `pr.comment` | `project`: string, `number?`: integer, `body?`: string, `review?`: string | Comment on a pull request. |
| `pr.diff` | `project`: string, `number?`: integer, `body?`: string, `review?`: string | Read a pull request's diff. |
| `pr.list` | `project`: string, `number?`: integer, `body?`: string, `review?`: string | List the repository's open pull requests. |
| `pr.review` | `project`: string, `number?`: integer, `body?`: string, `review?`: string | Review a pull request: approve, request changes, or comment. |
| `project.add` | `path`: string, `name?`: string | Register a folder as a project. |
| `project.home` | `project`: string, `here?`: boolean | Show which machine a project's home is on, or move it here with --here. |
| `project.import` | `project`: string, `from?`: string | Copy a project's board from today's Dispatch. |
| `project.link` | `machine`: string, `project`: string, `path`: string, `name?`: string, `team?`: string | Add a project whose home is on another of your machines. |
| `project.list` |  | List registered projects. |
| `project.move` | `project`: string, `to`: string | Make another of your machines a project's home, so it goes on there with this one off. |
| `project.remove` | `project`: string | Unregister a project. Its folder is left untouched; its open follow-ups are dropped. |
| `project.scripts` | `project`: string | The commands a person would run in a project: package.json scripts (run with the package manager its lockfile names), justfile recipes, Makefile targets, mise and moon tasks, and executable files in `scripts/` and `bin/`. Each workspace member lists its own. Nothing is run: pass an entry's `command` and `cwd` to `terminal.run`. |
| `project.set` | `project`: string, `parent?`: string | Nest a project under another, or put it back at the top. |
| `project.setPrivate` | `project`: string, `private`: boolean | Make a project private to its people, or open it again. Only one of its people may make it private; once it has an owner or admin, only they may. |
| `project.share` | `project`: string, `team`: string | Share a project into a team: its board moves, sealed, to the team's home. |
| `project.statuses.get` | `project`: string | The project's statuses in order, with each one's type, colour and description. |
| `project.statuses.set` | `project`: string, `statuses`: array | Set the project's statuses: names, types, order, colours and descriptions. |
| `project.workspaces` | `path`: string | The workspace members a repo declares (pnpm, npm or bun, cargo, moon), so each can be added as its own project: one repo, one checkout and worktree pool, a board and Overseer each. |
| `reaction.list` | `project`: string, `target`: string | The reactions on a task, comment or update, and who made each. |
| `reaction.toggle` | `project`: string, `target`: string, `emoji`: string | React to a task, comment or update with an emoji; the same again takes it back. |
| `run.bring` | `run`: string, `from`: string | Bring a run here from another of your machines, and go on with it. |
| `run.decide` | `tool`: string, `input?`: any, `stage`: string, `gate?`: string, `scratchpad?`: string, `cwd?`: string, `call?`: string | Decide a tool call the run's agent wants to make. |
| `run.diff` | `run`: string | A run's changes against its base: each file with its status, counts and hunks. |
| `run.export` | `run`: string, `file`: string, `replace?`: boolean | Put a run in a file, to go on with it on another computer. |
| `run.findings` | `project?`: string, `run?`: string, `all?`: boolean | List reviewed runs and their last review's findings, each citing its source (spec section, decision, overlapping work or criterion): live runs unless --all. |
| `run.finish` | `ok`: boolean, `result?`: string, `error?`: string | Say the run's current agent phase is over. |
| `run.get` | `run`: string | Show one run. |
| `run.heard` |  | What the run's person said that its agent, mid-turn, has not heard yet, and the mail its wake setting lets in; both are marked delivered. |
| `run.hello` |  | What a run's host starts: its phase, agent, prompt and caps. |
| `run.import` | `file?`: string, `received?`: string, `project?`: string, `fresh?`: boolean, `mode?`: any | Go on with a run from another computer, from the file `run.export` wrote. |
| `run.list` | `all?`: boolean, `project?`: string, `everywhere?`: boolean, `brief?`: boolean | List runs: live ones unless --all, of every project unless --project. |
| `run.log` | `run`: string, `after?`: integer | Follow a run's log: every entry so far, then each new one as it comes. |
| `run.merge` | `run`: string, `expectedHead?`: string | Merge a run. |
| `run.message` | `run`: string, `text`: string | Say something to a run's agent, as its person. |
| `run.move` | `run`: string, `to`: string | Move a run to another of your machines, where it goes on. |
| `run.outcome` | `run`: string, `waitMs?`: integer | A run's outcome: where it stands, what it verified (the project's checks, and the evidence and mutation tests its agent recorded) and its agent's last summary, so its dispatcher can review it without reading the transcript. |
| `run.parcelCheck` | `source`: object, `been?`: array | For `run.move`: find a run's project here, or clone it, before the run stops. |
| `run.parcelDrop` | `name`: string | For `run.bring`: forget a packed run that arrived. |
| `run.parcelGet` | `name`: string, `at`: integer | For `run.bring`: a piece of a packed run. |
| `run.parcelPack` | `run`: string | For `run.bring`: stop a run and pack it, to be taken in pieces. |
| `run.parcelPut` | `name`: string, `at`: integer, `data`: string | For `run.move`: keep a piece of a packed run here. |
| `run.parcelSource` | `run`: string | For `run.bring`: the project a run is in, as another machine can find it. |
| `run.record` | `kind`: string, `entry`: any | Record verification evidence, or the report a task asked for, on the run's task; or whether the agent is done. |
| `run.report` | `entries?`: array, `agentSession?`: string, `costUsd?`: number, `turns?`: integer, `tokens?`: integer, `agentPid?`: integer, `hostPid?`: integer | Report a run's log entries and what its agent has used. |
| `run.retry` | `run`: string | Try a failed run again: its agent's own session resumes with a turn that says to go on where it left off, in the same worktree with its commits. Not a new run. For a run whose agent ran out of usage (`failure.kind` `usage-limit`), any failed run whose agent's session can resume, and an `interrupted` run (the core restarted and could not resume it): this is its Resume. Refused for a run that did not fail (stopped, landed, still working) and when another run holds its task now. |
| `run.review` | `run`: string | Ask a reviewer agent to read a run's diff. Its verdict goes in the pull request's description; it blocks only under `review.gate: critical`, where a critical finding waits on the Overseer like failed checks. |
| `run.sendBack` | `run`: string, `why?`: string, `security?`: boolean | Send a run's agent back to fix something: its session resumes with `why` (and what failed, when its checks did) as the next turn. With `security`, every finding of its last security pass goes with it. |
| `run.start` | `project`: string, `task`: string, `agent?`: string, `program?`: string, `mode?`: any, `maxUsd?`: number, `maxTurns?`: integer, `model?`: string, `env?`: object, `context?`: string, `wait?`: boolean, `on?`: string | Dispatch a task: start its agent in a worktree, in a held terminal. |
| `run.stop` | `run`: string | Stop a run: end its agent and free its task. Its worktree stays. |
| `sealed.create` | `team`: string | Make a sealed project for a hosted team. |
| `sealed.hello` | `project`: string, `after`: integer | A sealed project's entries after `after`, and its snapshot when behind it. |
| `sealed.list` | `team`: string | A hosted team's sealed projects, each with what it is, sealed. |
| `sealed.putAbout` | `project`: string, `sealed`: any | Keep what a sealed project is (its name and repo), sealed. |
| `sealed.putSnapshot` | `project`: string, `n`: integer, `sealed`: any | Keep a sealed snapshot of a project at entry `n`. |
| `sealed.submit` | `project`: string, `sealed`: any | Line up one sealed change. |
| `sealed.submitMany` | `changes`: array | Line up several sealed changes, in order. Stops at the first that fails. |
| `search` | `query`: string, `kinds?`: array, `limit?`: integer | Search tasks, docs, projects and people in every project you can read, in one ranked list. |
| `server.login.poll` | `server`: string, `deviceCode`: string | Whether the person has approved a `server.login.start` code yet. On approval the core keeps the device token (never returned) and reconnects its servers. |
| `server.login.start` | `server`: string, `client?`: string, `invite?`: string | Start signing this core in to a Dispatch server: a code the person approves on its website. Then `server.login.poll` until it is approved. The app's way to do what `server login` does in a terminal. |
| `session.auth` | `token`: string | Act as a session from now on, on this connection. |
| `session.files` | `session`: string | The files a session's agent handed its person. |
| `session.get` | `session`: string | Show one session. |
| `session.join` | `client`: string, `key?`: string, `cwd?`: string | Join as an agent session; answers with its token. |
| `session.label` | `session?`: string, `label`: string | Say what a session is working on. |
| `session.leave` |  | End the calling session: the agent is done. |
| `session.list` | `ended?`: boolean | List the sessions on this machine and where each one is, then teammates' sessions in the projects this core shares (each with its `machine`; only its own core can act on it). |
| `session.plan` | `session`: string | A session's task list, as its agent last set it. |
| `session.pull` | `session`: string | The pull request of a session's branch, with its checks, read with your `gh`. |
| `session.pullAutoMerge` | `session`: string, `number`: integer, `head`: string, `on`: boolean | Ask GitHub to merge a session's pull request once its checks pass, or take that back. Refused where GitHub waits for no check, and never merges by itself. |
| `session.purpose` | `session?`: string, `purpose`: string, `tags?`: array | Say what a session is for. |
| `session.remove` | `session`: string, `force?`: boolean | Remove a session and its record: an ended or stalled one at once. |
| `session.setPlan` | `steps`: array | Show your person your task list: the steps you will take and where each stands. Set it when work takes more than a couple of steps, and again as each step finishes, with one step `active`. It replaces the whole list. |
| `session.shareFile` | `path`: string, `note?`: string | Hand your person a file you made (a report, a screenshot, a build): it shows on your session's page, where they can open it. Share what they asked for, not working files. |
| `session.taskOutput` | `session`: string, `task`: string, `bytes?`: integer | The end of a background command's output. |
| `session.taskStop` | `session`: string, `task`: string, `bytes?`: integer | Stop a session's background command: signals the processes writing its output. |
| `session.tasks` | `session`: string | A session's background shell commands and subagents, with their state, from its transcript. `known` is false until its MCP names the transcript. |
| `session.transcript` | `path`: string | Name your own transcript file (under `~/.claude/projects/`), so your person's Tasks pane can show your background commands and subagents. The MCP does this when it joins. |
| `session.whoami` |  | Show the calling session. |
| `sim.boot` | `device`: string, `window?`: boolean, `wait?`: boolean | Boot a simulator and wait until it is ready (headless unless `window`). |
| `sim.build` | `device?`: string, `folder`: string, `scheme?`: string | Build an Xcode project's app for a booted simulator (`xcodebuild`), answering with the `.app` to install and its bundle id. Takes as long as the build. A session builds only inside its own folder. |
| `sim.install` | `device?`: string, `app`: string | Install a built `.app` on a booted simulator. |
| `sim.launch` | `device?`: string, `bundleId`: string, `args?`: array, `relaunch?`: boolean | Launch an installed app by its bundle id. |
| `sim.list` | `device?`: string | List the iOS simulators and their state, and whether tapping works (`idb`). |
| `sim.openurl` | `device?`: string, `url`: string | Open a URL or deep link on a booted simulator. |
| `sim.screenshot` | `device?`: string, `jpeg?`: boolean | A booted simulator's screen as a PNG or JPEG (base64), its size in pixels, and its pixels per point when `idb` works (taps are in points). |
| `sim.shutdown` | `device?`: string | Shut a simulator down. |
| `sim.swipe` | `device?`: string, `x`: number, `y`: number, `x2`: number, `y2`: number, `durationMs?`: integer | Swipe from one point to another (needs `idb`). |
| `sim.tap` | `device?`: string, `x`: number, `y`: number, `durationMs?`: integer | Tap a booted simulator's screen at a point (needs `idb`). |
| `sim.type` | `device?`: string, `text`: string | Type text into the focused field (needs `idb`). |
| `skill.list` | `project?`: string | List the skills an agent here would load (user, project and enabled plugin skills): each one's name, description and source, and whether runs and the Overseer get it. Never a skill's body. |
| `slack.channels` | `botToken?`: string | The Slack channels the app's bot is in: those it can watch. |
| `slack.connect` | `project`: string, `appToken`: string, `channels`: array, `botToken?`: string, `replies?`: boolean | Turn messages in Slack channels into triage tasks in a project. |
| `slack.disconnect` |  | Stop the Slack gateway and forget its tokens. |
| `slack.set` | `project?`: string, `channels?`: array, `replies?`: boolean | Change which channels are watched, where their messages go, or whether threads hear about merges. |
| `slack.status` |  | Whether the Slack gateway is set up, how its connection stands, and its latest replies. |
| `sync.release` | `project`: string, `from?`: string, `cid?`: string | Stop this core syncing the project. |
| `sync.role` | `project`: string | Which core syncs this project with Linear or GitHub. |
| `sync.take` | `project`: string, `from?`: string, `cid?`: string | Make this core the one that syncs the project. |
| `task.append` | `project`: string, `id`: string, `kind`: string, `entry`: any, `cid?`: string | Append a record to a task: a comment, finding, ledger entry or evidence. |
| `task.attach` | `project`: string, `id`: string, `file`: string, `title?`: string | Attach a file to a task; refer to it in Markdown as `asset:<name>`. |
| `task.branch` | `project`: string, `id`: string, `person?`: string | The git branch name for a task: `<person>/dis-123-short-title`. |
| `task.children` | `project`: string, `id`: string | The tasks under a container, from every board: those whose `parent`, `milestone` or `initiatives` names it, every status included. |
| `task.claim` | `project`: string, `id`: string, `holder`: string, `writes?`: array, `cid?`: string | Claim a task for a holder, declaring the paths it expects to change. |
| `task.comment` | `project`: string, `id`: string, `text`: string, `cid?`: string | Comment on a task. |
| `task.create` | `project`: string, `title`: string, `body?`: string, `status?`: string, `kind?`: string, `priority?`: string, `parent?`: string, `labels?`: array, `blockedBy?`: array, `writes?`: array, `assignee?`: string, `fields?`: object, `id?`: string, `cid?`: string | Create a task. |
| `task.detach` | `project`: string, `id`: string, `name`: string | Take a file off a task. Its bytes stay with the core. |
| `task.get` | `project`: string, `id`: string | Show a task, with its records. |
| `task.history` | `project`: string, `id`: string | A task's history from the log: who changed which field when, from what to what, with comments and records, and the time it spent in each status. |
| `task.link` | `project`: string, `id`: string, `url`: string, `title?`: string, `remove?`: boolean | Link a URL to a task, with a title. The same URL twice keeps one; `--remove` takes it off. |
| `task.list` | `project`: string, `status?`: string, `kind?`: string, `parent?`: string, `label?`: string, `assignee?`: string, `milestone?`: string, `all?`: boolean | List tasks, open ones unless --all. |
| `task.move` | `project`: string, `id`: string, `to`: string | Move a task, with its sub-issues, comments and records, to another project. |
| `task.next` | `project`: string, `limit?`: integer | What to work on next: ready, unblocked, unclaimed work, best first. |
| `task.number` | `project`: string, `cid?`: string | Give every task without a number one, oldest first, so each has a key. |
| `task.query` | `project?`: string, `everywhere?`: boolean, `q?`: string, `filter?`: any, `sort?`: array, `group?`: string, `subGroup?`: string, `emptyGroups?`: boolean, `archived?`: boolean, `limit?`: integer, `format?`: string, `columns?`: array | Find tasks with Linear's filters, sorted and grouped, with counts. |
| `task.ref` | `project`: string, `text`: string | Which task an id or key names from a project's board, on any board. |
| `task.release` | `project`: string, `id`: string, `holder`: string, `cid?`: string | Release a claim. Only its holder can. |
| `task.remind` | `project`: string, `id`: string, `atMs`: integer, `note?`: string, `who?`: string | Remind someone (you, by default) of a task at a time; it lands in their inbox then. |
| `task.remove` | `project`: string, `id`: string, `purge?`: boolean, `cid?`: string | Remove a task to the trash, where it can be restored for thirty days. |
| `task.restore` | `project`: string, `id`: string, `cid?`: string | Bring a task back from the trash, as it was. |
| `task.search` | `project?`: string, `everywhere?`: boolean, `query`: string, `archived?`: boolean, `limit?`: integer | Search tasks by words, a key or an id, best first. |
| `task.set` | `project`: string, `id`: string, `status?`: string, `title?`: string, `priority?`: string, `assignee?`: string, `fields?`: object, `base?`: object, `cid?`: string | Change a task's fields. |
| `task.setMany` | `project`: string, `ids`: array, `status?`: string, `title?`: string, `priority?`: string, `assignee?`: string, `fields?`: object, `cid?`: string | Set the same fields on many tasks, all or none. |
| `task.subscribe` | `project`: string, `id`: string, `who?`: string | Follow a task, to hear of its comments and status changes. |
| `task.subscribers` | `project`: string, `id`: string | Everyone following a task. |
| `task.tidy` | `project`: string | Purge the trash after thirty days, archive closed tasks after `autoArchiveDays` and close work not started after `autoCloseStaleDays` (both in `.dispatch/config.yml`). |
| `task.trash` | `project`: string | List the trash: removed tasks that can still be restored, newest first. |
| `task.triage` | `project`: string, `id`: string, `action`: string, `status?`: string, `assignee?`: string, `reason?`: string, `of?`: string, `untilMs?`: integer | Accept, decline, mark duplicate or snooze a task in triage, in one action. |
| `task.unsubscribe` | `project`: string, `id`: string, `who?`: string | Stop following a task, even one you follow without asking (you made it, were assigned, commented or were mentioned). |
| `team.append` | `team`: string, `entry`: any | Add a signed entry to a hosted team's device list. |
| `team.depart` | `team`: string, `device`: string, `choice`: string | Decide a departure a server reported: `approve` removes the device from the team's key (a new epoch without it); `deny` keeps it. Refused unless the departure is `asked` or `failed`. |
| `team.departures` | `team?`: string | Devices a server says have left a team, and what was decided. |
| `team.devices` | `team`: string | The team's devices, checked against the signed list. |
| `team.envelopes` | `team`: string, `device`: string | The sealed team keys for one device. |
| `team.found` | `machine`: string, `name?`: string | Found a team hosted on one of your machines, which never gets its key. |
| `team.host` | `founding`: any | For a team's founder: host its device list here. |
| `team.hosted` | `machine`: string | The team a server hosts, for `team.recover` when only the server is known. |
| `team.invite` | `team`: string, `hours?`: integer | Make a one-time link that lets a new device join. |
| `team.join` | `link`: string, `machine?`: string, `name?`: string | Join a team with an invite link. |
| `team.leave` | `team`: string | Leave a team: sign this device out of it and forget its keys here. |
| `team.members` |  | The teams this device belongs to and the devices on each, with their names, which one is this device, and its presence: what the hosting server last saw of it, or else `online` when it synced or sent a change in the last five minutes. |
| `team.projects` | `team`: string | The projects shared with a team: which are here, and which a teammate shared that you can add with `project.link`. |
| `team.putEnvelopes` | `team`: string, `envelopes`: array | Store team keys sealed to devices. |
| `team.putInvite` | `team`: string, `id`: string, `sealed`: any, `expiresMs`: integer | Store a sealed invite until it is taken or expires. |
| `team.recover` | `team`: string, `machine`: string, `phrase`: string, `name?`: string | Add this device to a team with its recovery phrase. |
| `team.remove` | `team`: string, `device`: string | Remove a device. A new key is made for the rest; the removed device keeps what it had. |
| `team.roster` | `team`: string, `have?`: string | A hosted team's signed device list. |
| `team.takeInvite` | `id`: string | Hand out a sealed invite, once. |
| `template.create` | `project`: string, `name`: string, `fields`: object, `description?`: string, `children?`: array, `default?`: boolean, `schedule?`: any, `id?`: string | Save a task template: the new task's fields, its sub-tasks, whether it is the default, and a schedule to make one every day, week or month. |
| `template.get` | `project`: string, `id?`: string | One template, by id or name; with none, the project's default. |
| `template.list` | `project`: string | The project's task templates, with each one's schedule if it recurs. |
| `template.remove` | `project`: string, `id?`: string | Remove a template. Tasks made from it stay. |
| `template.run` | `project`: string | Make now the recurring tasks that are due, as the daily timer does. A schedule makes one task per day it falls on, however often this runs. |
| `template.set` | `project`: string, `id`: string, `name?`: string, `fields?`: object, `description?`: string, `children?`: array, `default?`: boolean, `schedule?`: any | Change a template. `schedule: null` stops it recurring. |
| `template.use` | `project`: string, `template?`: string, `title?`: string, `fields?`: object, `parent?`: string, `cid?`: string | Create a task, and its sub-tasks, from a template (the default when none is named). `title` and `fields` override the template's. |
| `terminal.attach` | `terminal`: string, `cols?`: integer, `rows?`: integer, `observe?`: boolean, `window?`: integer, `backlog?`: integer | Attach to a running terminal: see its screen, then everything it prints. |
| `terminal.credit` | `attach`: string, `bytes`: integer | Give an attachment with a `window` more credit. |
| `terminal.detach` | `attach`: string | Detach from a terminal. Its program keeps running. |
| `terminal.focus` | `attach`: string, `focused`: boolean | Tell a terminal you attached to that your window gained or lost focus. |
| `terminal.get` | `terminal`: string | Show one terminal. |
| `terminal.input` | `attach`: string, `text?`: string, `data?`: string | Type into a terminal you attached to. |
| `terminal.keep` | `terminal`: string, `off?`: boolean | Recover a terminal if its program is lost. |
| `terminal.kill` | `terminal`: string | End a terminal's program. |
| `terminal.list` |  | List terminals: running ones and finished ones not yet removed. |
| `terminal.read` | `terminal`: string, `history?`: integer | Read a terminal's screen as text, without attaching. |
| `terminal.remove` | `terminal`: string | Forget a finished terminal and delete its saved output. |
| `terminal.resize` | `attach`: string, `cols`: integer, `rows`: integer | Tell a terminal you attached to your new size. |
| `terminal.run` | `command?`: string, `argv?`: array, `cwd?`: string, `name?`: string, `keep?`: boolean, `wait?`: boolean, `outlive?`: boolean, `timeoutMs?`: integer | Start a program in a new terminal that outlives the core. |
| `terminal.send` | `terminal`: string, `text`: string, `enter?`: boolean | Type text into a running terminal. |
| `token.auth` | `token`: string | Act with a personal API token from now on, on this connection. |
| `token.create` | `name`: string, `scope`: any, `expiresDays?`: integer | Make a personal API token for a script or another tool. |
| `token.list` |  | List personal API tokens: never their secrets. |
| `token.revoke` | `id`: integer | Revoke a personal API token. Connections using it are refused from their next call. |
| `triage.applySuggestion` | `project`: string, `id`: string | Apply the triage proposal's labels, assignee and parent. The Overseer needs an `edit-task` grant. |
| `triage.duty` | `project`: string | Who is on triage duty for a project now, and the rotation. |
| `triage.intake` | `project`: string, `from`: string, `body`: string, `subject?`: string | File a request from someone outside as one task in triage, its words fenced as theirs. |
| `triage.queue` | `project`: string | A project's tasks waiting in triage, oldest first, and who is on duty. |
| `triage.setDuty` | `project`: string, `people`: array, `rotationDays?`: integer | Set who is on triage duty for a project: one person, or several taking turns. |
| `triage.suggest` | `project`: string, `id`: string | Propose labels, an assignee, a parent and likely duplicates for a task in triage, from the tasks most like it. |
| `update.delete` | `project`: string, `id`: string | Delete your update. |
| `update.edit` | `project`: string, `id`: string, `health?`: string, `body?`: string | Change your update's health or text. |
| `update.late` | `project`: string | Projects and initiatives whose scheduled update is overdue, with who should post it. |
| `update.list` | `project`: string, `container`: string | A container's updates, newest first, and its health. |
| `update.post` | `project`: string, `container`: string, `health`: string, `body`: string | Post an update with health (on track, at risk, off track) on a project, initiative or milestone. |
| `usage.configure` | `retryAtReset?`: boolean | Change what the core does when an agent runs out of usage; each setting given replaces the stored one. `retryAtReset` tries a run or an Overseer conversation again by itself, once, when its agent said its usage resets. |
| `usage.settings` |  | What the core does when an agent runs out of usage: `retryAtReset`. |
| `view.create` | `project?`: string, `everywhere?`: boolean, `name`: string, `scope?`: any, `q?`: string, `query?`: object, `display?`: any, `icon?`: string, `color?`: string, `description?`: string, `id?`: string | Save a view: a name and a `task.query` query, with how to show it. |
| `view.get` | `project?`: string, `id`: string | Show one view. |
| `view.list` | `project?`: string | Your views: the project's team views (every project's when none is named) and your personal ones. |
| `view.remove` | `project?`: string, `id`: string | Remove a view. |
| `view.run` | `project?`: string, `id`: string, `limit?`: integer | Run a saved view: its tasks, groups and counts, as `task.query` answers. |
| `view.set` | `project?`: string, `id`: string, `name?`: string, `q?`: string, `query?`: object, `display?`: any, `icon?`: string, `color?`: string, `description?`: string | Change a view's name, query or display. |
| `watch.list` | `ended?`: boolean | The watches that are on or waiting on approval; a run sees its own. |
| `watch.start` | `project?`: string, `title`: string, `command?`: string, `on?`: object, `everySecs?`: integer, `until?`: string, `expiresInMins?`: number, `for?`: string | Watch something and be told when it changes: run `command` every `everySecs` until it exits 0, whenever its output changes, or on each new line; or follow a run (`on`) until it reaches a state. |
| `watch.stop` | `id`: string | Stop a watch. |
| `webhook.add` | `project`: string, `url`: string, `events?`: array | Post a project's events to a URL as they happen, signed. |
| `webhook.deliveries` | `id`: integer | A webhook's latest deliveries: what was sent, how it went, when it is tried next. |
| `webhook.list` | `project`: string | List a project's webhooks: never their secrets. |
| `webhook.remove` | `id`: integer | Remove a webhook and its queued deliveries. |
| `worktrees.clean` | `dryRun?`: boolean, `only?`: array | Clean up worktrees now: remove those whose work is done (merged, landed or cancelled, with nothing uncommitted or unpushed) and delete build output in idle ones, by `worktrees.settings`. Run with --dry-run first: it lists what would go and frees nothing; pass that list as `only` to clean just it. A session (the Overseer) may only dry-run it. |
| `worktrees.configure` | `cleanup?`: any, `afterDays?`: integer, `pruneBuildOutput?`: boolean, `projects?`: boolean, `folder?`: string | Change the worktree settings; each one given replaces the stored one. `folder` takes an absolute path (`~/` allowed), or empty for the default; it applies to runs started after. |
| `worktrees.settings` |  | Where runs put their worktrees (`folder`; `defaultFolder` when unset) and when worktrees are cleaned up: `cleanup` (on-land, after-days, never), `afterDays`, `pruneBuildOutput` and `projects`. |
| `worktrees.usage` |  | Disk use of every worktree of this machine's projects: each one's size and build output, and totals by kind (run, project, build). |
