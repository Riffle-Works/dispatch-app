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

Then pair: on the Mac open Dispatch › Settings › iPhone and choose **Show
pairing code** (or run `dispatch-core phone pair`), and scan it from the app (or
paste its link). A phone can pair with several Macs and
switch between them in the Mac tab. `dispatch-core phone list` shows paired
phones and `dispatch-core phone revoke <id>` unpairs one; Settings shows and
unpairs them too. To try a relay of your own, run one locally and point the core
at it:

```sh
bun run apps/remote-relay/src/main.ts   # in the dispatch monorepo; :8080
DISPATCH_REMOTE_RELAY=ws://127.0.0.1:8080 dispatch-core core restart
```

A phone accepts `ws://` only for a relay on the same machine (the Simulator);
a real phone needs the hosted `wss://` relay.

## On your own iPhone

The app reaches your Mac through the hosted relay, `wss://remote.dispatch.foo`,
which every core uses unless `DISPATCH_REMOTE_RELAY` says otherwise. Nothing on
the network needs setting up. `app.json` already names the signing team
(`6G9AQYBJ47`), and this Mac has an Apple Development certificate for it.

The shortest path is a Release build straight onto the phone over a cable (it
carries its JavaScript, so it runs without Metro):

1. Plug the iPhone into the Mac, unlock it and tap **Trust**.
2. On the iPhone, turn on **Settings › Privacy & Security › Developer Mode**
   (it restarts once). It only appears after step 1.
3. In Xcode, open **Settings › Accounts** and check the Apple ID for team
   `6G9AQYBJ47` is signed in.
4. Build and install:

   ```sh
   cd mobile
   bun install
   bunx expo run:ios --device --configuration Release
   ```

   Pick the iPhone when asked. The first build registers the app id
   `com.wsoule.dispatch` and the phone with your team, and makes the
   development profile. If it stops on signing, open
   `ios/Dispatch.xcworkspace`, choose the Dispatch target, then **Signing &
   Capabilities**, tick **Automatically manage signing** with team
   `6G9AQYBJ47`, and run again.
5. On the iPhone, the first launch may say the developer is untrusted. Go to
   **Settings › General › VPN & Device Management**, tap your developer
   certificate, then **Trust**.
6. On the Mac, open **Dispatch › Settings › iPhone › Show pairing code** (or
   run `dispatch-core phone pair`). In the app, choose **Use the camera**, scan
   the code, check the key it shows matches the Mac's, and tap **Pair**.

A development build keeps working for a year. To install without a cable, and
to update from the phone, use TestFlight instead of steps 4 and 5:

1. In App Store Connect, create an app with bundle id `com.wsoule.dispatch`.
2. Run `bunx expo prebuild --platform ios`, then open
   `ios/Dispatch.xcworkspace` and choose **Any iOS Device**.
3. Choose **Product › Archive**, then in the Organizer choose **Distribute
   App › TestFlight & App Store** and upload. Export compliance is already
   answered in `app.json`.
4. In App Store Connect › TestFlight, add yourself as an internal tester, then
   install the TestFlight app on the iPhone and accept the invite.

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
