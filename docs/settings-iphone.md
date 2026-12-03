# Settings › iPhone — spec

The panel in the Mac app's Settings that pairs the Dispatch iPhone app with
this Mac, lists paired phones and unpairs one. It is for the Tauri + React +
shadcn shell. A GPUI version was built and checked first (commit `4da7079` on
branch `phone-settings`; screenshots under `phone-settings/` on the
`pr-screenshots` branch); this spec carries what that taught over, and that
mod is not shipped.

Everything on the panel is a core call. The phone itself and the relay are
described in dispatch-core's `docs/plans/2026-12-01-phone-link.md`.

## Core methods

All three are operator-only (a phone can never call them).

| Method | Params | Result |
| --- | --- | --- |
| `phone.pair` | `name?: string` (what the phone lists this Mac as; the Mac's name when left out) | `url`, `relay`, `relayId`, `fingerprint`, `expiresAtMs`, `name`, `qr` |
| `phone.list` | none | `phones: [{ id, name, pairedAtMs, seenAtMs?, connected }]`, `relay`, `link: { state, relayId?, error? }` |
| `phone.revoke` | `phone: string` (an `id` from `phone.list`) | `{ revoked }`; `not_found` when no such phone |

- `url` is `dispatch-remote://pair?v=2&…`. It holds a one-time code: show it
  only while the code is on screen, never log it or put it in a toast.
- `qr` is the QR code of `url` as rows of `1` (dark) and `0` (light), with no
  quiet zone. Draw it yourself from these rows; no QR library is needed.
- `fingerprint` is 64 bits of a hash of the core's key, four groups of four
  hex digits (`c13c 6104 19b1 da38`). The phone shows the same value before
  its Pair button; the person compares them.
- `expiresAtMs` is ten minutes after the call. A new `phone.pair` replaces the
  last code; the first phone to use a code burns it.
- `link.state` is `off` (`DISPATCH_REMOTE=off`), `idle` (no phone and no live
  code, so the core does not dial), `connecting`, `connected` or `error`
  (with `error` saying why).
- `connected` on a phone is true while a session of it is open.

## What the panel shows

One section, **iPhone**, after Linear and before Projects.

1. **Not showing a code** (the default):
   - Row: title *Pair an iPhone*; text *Answer agents, watch runs and merge
     work from your phone. It reaches this Mac through the relay, encrypted
     end to end.* followed by the link line, e.g. *Through
     wss://remote.dispatch.foo: connected.* (with the error when `error`).
   - Primary button **Show pairing code** (`phone.pair`). While the call runs
     it reads *Making a code…* and is disabled.
   - When `link.state` is `off`, the button is disabled and the text says the
     phone link is off (`DISPATCH_REMOTE=off`).
2. **Showing a code**:
   - Row: title *Scan with the Dispatch app*; text *On the iPhone, open
     Dispatch and choose Use the camera. Before you tap Pair, check the app
     shows this key: `<fingerprint>`. The code works once, until `<time>`.*;
     a quiet **Hide** action that clears the code.
   - Below it, the QR code on the left and, on the right, *Or paste this link
     into the app:* and the `url` in mono, selectable, with a Copy button.
   - The code is drawn **black on white** with a white quiet zone of at least
     3 modules, in both themes, so a camera reads it. 4px modules give about
     250px for a typical code (about 60 modules); keep it at least 200px.
   - While the code shows, call `phone.list` every 2s. When the number of
     phones goes up, the code is spent: hide it and toast *Phone paired*.
     Hide it too once `expiresAtMs` passes.
3. **Paired phones** (always, under the above):
   - One row per phone: its `name`; *Paired 3m ago.* then *Connected now.*,
     *Last seen 2h ago.* or *Not seen yet.*; a quiet **Unpair** action
     (`phone.revoke`, then a toast *`<name>` is unpaired*). Unpair needs no
     confirm dialog: pairing again takes a minute.
   - With none: a row *No phones paired*.
4. **Refresh**: `phone.list` every 10s while the panel is open, and right
   after every pair or unpair.
5. **Errors**: a refused call shows a toast with the core's message and hint;
   the panel keeps what it last had.

## Checks for the new panel

- The QR code it draws decodes to exactly `url` (the GPUI prototype was
  checked with `jsQR` on a screenshot).
- Pairing the iOS Simulator app through the deployed relay makes the phone
  appear as *Connected now* within 2s, and the code goes away.
- Unpair removes it; `dispatch-core phone list` agrees, and the phone app then
  shows the Mac as offline.
- Screenshots in light and dark of: no phones, code shown, one phone paired.
