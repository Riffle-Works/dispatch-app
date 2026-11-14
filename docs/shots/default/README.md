# The default screen against Dispatch 0.56

Shot by `the_default_screen_shots` (`just check-window`) on a fresh app folder
at 1440×900: a `storefront` project whose two runs ask their person a question
with choices. `first-run-*` has the first-start welcome; `overseer-*` is after
Dismiss. The target is 0.56's Overseer screen (pr-236, 2026-11-10).

| | 0.56 | Now |
| --- | --- | --- |
| Shell | Sidebar (252) on `#1a1a19`, main on `#20201f`, hairline `#2f2e2c` | The same tokens (`themes/dark.json`), `sidebar` mod at 252 |
| Sidebar head | `D` tile, Dispatch over the project, ⌃⌄ and collapse | Same; ⌃⌄ moves to the next project, collapse uses the `focus` layout |
| Rows | Overseer · Issues · Needs you · My week · Timeline · Graph · Threads · Landing · Docs · Runs, icons, amber counts, purple unread | Same order, own stroke icons, amber needs-you counts, purple unread mail count |
| Foot | Settings; avatar, name, Operator, theme icon | Same (the name from `DISPATCH_APP_PERSON`, else the login) |
| Header | `project / Overseer`, Search or jump to… ⌘K | Same, no ⌘K: a mod cannot focus a box yet |
| Setup banner | Claude Code isn't signed in | A setup line in the header only while the core is missing or down: the core cannot tell sign-in |
| Coming in | Needs you card with amber edge, Work group, question chip, words, task id and age, choice chips | Same, choices read from the question's message, plus Reply |
| Noted | Notes with Make task / Dismiss | Notifications with Mark all read: the core has no notes |
| Center | Browser top right; What should we work on?; model and mode pickers; attach; purple send | Plans instead of Browser; the same empty state, starters as chips; model (the open conversation's, else the pick) and mode (Default / Auto · 1h from the core's grants); no attach |
| Going out | Landing, Merge all ready (5) | Same words; the count is open pull requests |

Differences that remain: the welcome card (new), the starters' chips (0.56
showed them only on an empty project), no attach button, and the width split
(the three columns share the middle 1 : 1.2 : 1 instead of fixed 340s, so a
small window keeps a usable conversation).
