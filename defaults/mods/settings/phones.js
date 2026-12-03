// Settings › iPhone: pair the Dispatch app on a phone, see which phones are
// paired, and unpair one. Everything is a core call (`phone.pair`,
// `phone.list`, `phone.revoke`); this file keeps what the core last said and
// draws it, the QR code included (the core sends its modules as rows).

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { call, run, theme, px } from "dispatch";
import { button, link, ago } from "./ui.js";

// How often the phone list is asked for, and how often while a code shows
// (so a phone that just paired appears at once), in milliseconds.
const EVERY = 10000;
const SHOWING_EVERY = 2000;
// One QR module, in pixels, and the light margin around the code, in modules.
const MODULE = 4;
const QUIET = 3;

// A QR code from the core's rows of `1` (dark) and `0`, black on white so a
// camera reads it in either theme. Runs of one colour are one element each.
export function qrCode(rows) {
  const side = (rows.length + QUIET * 2) * MODULE;
  const code = v_flex().bg("#ffffff").p(px(QUIET * MODULE)).w(px(side)).h(px(side));
  for (const row of rows) {
    const line = h_flex().h(px(MODULE));
    let i = 0;
    while (i < row.length) {
      let j = i;
      while (j < row.length && row[j] === row[i]) j++;
      line.child(div().w(px((j - i) * MODULE)).h(px(MODULE)).bg(row[i] === "1" ? "#000000" : "#ffffff"));
      i = j;
    }
    code.child(line);
  }
  return code;
}

// What the core last said about paired phones and the code on show.
export class Phones {
  constructor(cx) {
    this.cx = cx;
    this.list = null; // phone.list
    this.offer = null; // phone.pair, while its code is live
    this.failure = null;
    this.busy = null;
    this.asked = 0;
    this.polling = false;
  }

  refresh(now = false) {
    const every = this.offer ? SHOWING_EVERY : EVERY;
    if (!now && Date.now() - this.asked < every) return;
    this.asked = Date.now();
    this.cx.spawn(async (cx) => {
      try {
        const before = this.list?.phones?.length ?? 0;
        this.list = await call("phone.list", {});
        this.failure = null;
        // A phone paired with the code on show: the code is spent.
        if (this.offer && (this.list.phones?.length ?? 0) > before) {
          this.offer = null;
          run("toast", { title: "Phone paired", level: "success" });
        }
        if (this.offer && Date.now() >= this.offer.expiresAtMs) this.offer = null;
      } catch (e) {
        this.failure = String(e?.message ?? e);
      }
      cx.notify();
    });
  }

  act(words, step) {
    this.busy = words;
    this.cx.notify();
    this.cx.spawn(async (cx) => {
      try {
        const said = await step();
        if (said) run("toast", { title: said, level: "success" });
      } catch (e) {
        run("toast", { title: `${words} did not work`, body: String(e?.message ?? e), level: "error" });
      }
      this.busy = null;
      this.refresh(true);
      cx.notify();
    });
  }

  pair() {
    this.act("Making a code", async () => {
      this.offer = await call("phone.pair", {});
      this.poll();
      return null;
    });
  }

  // While a code shows, asks often so a phone that pairs appears at once and
  // the code goes away when it is spent or expires.
  poll() {
    if (this.polling) return;
    this.polling = true;
    this.cx.spawn(async (cx) => {
      while (this.offer) {
        await cx.sleep(SHOWING_EVERY);
        this.refresh(true);
      }
      this.polling = false;
    });
  }

  revoke(phone) {
    this.act("Unpairing", async () => {
      await call("phone.revoke", { phone: phone.id });
      return `${phone.name} is unpaired`;
    });
  }

  // The section's rows: the link to the relay, the code while it shows,
  // then each paired phone.
  rows(row) {
    const t = theme();
    const tok = t.tokens;
    const small = (text) => div().text_size(px(t.text.small)).text_color(tok.muted).child(text);
    const out = [];
    const list = this.list;
    if (!list) {
      out.push(row("iPhone", this.failure ?? "Asking the core…", []));
      return out;
    }
    const linkState = list.link ?? {};
    const relay = `Through ${list.relay}: ${linkState.state ?? "unknown"}${linkState.error ? ` (${linkState.error})` : ""}.`;
    const offer = this.offer;
    if (offer) {
      out.push(
        row(
          "Scan with the Dispatch app",
          `On the iPhone, open Dispatch and choose Use the camera. Before you tap Pair, check the app shows this key: ${offer.fingerprint}. The code works once, until ${new Date(offer.expiresAtMs).toLocaleTimeString()}.`,
          [link("phone-hide-code", "Hide", () => ((this.offer = null), this.cx.notify()))],
        ),
      );
      out.push(h_flex().id("phone-code").py(px(10)).gap(px(16)).items_center().child(qrCode(offer.qr ?? [])).child(v_flex().gap(px(6)).max_w(px(320)).child(small("Or paste this link into the app:")).child(div().text_size(px(t.text.small)).font_family(t.fonts.mono).child(offer.url))));
    } else {
      out.push(
        row("Pair an iPhone", `Answer agents, watch runs and merge work from your phone. It reaches this Mac through the relay, encrypted end to end. ${relay}`, [
          button("phone-pair", this.busy ?? "Show pairing code", () => this.pair(), { primary: true }),
        ]),
      );
    }
    const phones = list.phones ?? [];
    if (!phones.length) out.push(row("No phones paired", null, []));
    for (const p of phones) {
      const seen = p.connected ? "Connected now." : p.seenAtMs ? `Last seen ${ago(p.seenAtMs)}.` : "Not seen yet.";
      out.push(row(p.name, `Paired ${ago(p.pairedAtMs)}. ${seen}`, [link(`phone-revoke-${p.id}`, "Unpair", () => this.revoke(p))]));
    }
    return out;
  }
}
