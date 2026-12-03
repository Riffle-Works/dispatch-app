# Dispatch for iPhone

Answer agents, watch runs and merge work from your phone, through the hosted
relay. No VPN, and no Dispatch token on the phone. The app is a client of the
Dispatch core (`dispatch-core`, Rust): its JSON-RPC API, carried end to end
encrypted through the relay. The relay and its handshake are in
`docs/specs/2026-11-06-remote-access-design.md`; the core's side is
`docs/plans/2026-12-01-phone-link.md` in `dispatch-core`.

## Run it

You need Xcode for a device or simulator build, and [Bun](https://bun.sh).

```sh
cd mobile
bun install
bun run ios                 # expo run:ios: prebuild, pods, build, launch
```

Checks, without Xcode:

```sh
bun run typecheck
bun test
bun run build               # expo export for iOS into dist/
```

`src/relay/` is the phone's end of the relay protocol (the sealed handshake,
pairing links, the connection), moved here from the old monorepo's
`packages/remote`. The relay itself is still `apps/remote-relay` there. The
colours in `src/theme.gen.ts` were generated from the old desktop's tokens and
are now a plain file.

Then pair: on the Mac run `dispatch-core phone pair` and scan the code it
prints from the app (or paste its link). A phone can pair with several Macs and
switch between them in the Mac tab. `dispatch-core phone list` shows paired
phones and `dispatch-core phone revoke <id>` unpairs one. Until the hosted relay
is up, run one locally and point the core at it:

```sh
bun run apps/remote-relay/src/main.ts   # in the dispatch monorepo; :8080
DISPATCH_REMOTE_RELAY=ws://127.0.0.1:8080 dispatch-core core restart
```

A phone accepts `ws://` only for a relay on the same machine (the Simulator);
a real phone needs the hosted `wss://` relay.

## What it does

- **Needs you:** everything the core says waits on you (`overseer.attention`):
  tool approvals, questions, the Overseer's proposed actions, runs ready to
  merge or failed. Each answer is `overseer.answer`. The tab's badge counts
  them.
- **Runs:** the best next tasks of each project (`task.next`), each with Start,
  then live runs, each with its log and a stop button. **New** writes a task:
  the first line is its title, and Save and start runs it straight away.
- **Overseer:** the Mac's newest open Overseer conversation, with cards to
  confirm its actions and allow its tool calls.
- **Review:** runs ready to merge, with a pull request open, or with failed
  checks: merge, send back with a reason, or ask for a review.
- **Mac:** connection status, switching between paired Macs, pairing another,
  and forgetting one.

## Send a page from Safari

Until the app has its own share extension, an iOS Shortcut can send a page into
a new task. Make a shortcut that shows in the share sheet, takes Safari web
pages, and opens this URL, with each value URL-encoded:

```text
dispatch-remote://task/new?title=<page title>&url=<page URL>
```

`text=<anything>` works too. The link only fills in the New task screen. Nothing
is saved or started until you tap.
