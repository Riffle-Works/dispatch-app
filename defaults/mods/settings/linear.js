// Settings › Linear: sign in to Linear from the window, then connect each
// project to a team, sync it, import its issues or disconnect it, without a
// terminal. Everything here is a core call (`linear.*`, `integrate.*`,
// `sync.take`); this file only keeps what the core last said and draws it.

import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { call, run, theme, px } from "dispatch";
import { button, chip, link, ago } from "./ui.js";

// How often the account and each project's sync are asked for, and how often
// while a browser sign-in waits, in milliseconds.
const EVERY = 10000;
const WAITING_EVERY = 1500;

// Board statuses as they ship, and the state a new Linear team has for each.
// Offered when a project's statuses have no Linear state of the same name.
const SUGGESTED = { draft: "Backlog", ready: "Todo", working: "In Progress", landed: "Done", dropped: "Canceled" };

// Seconds between sync passes for a project connected here. Several projects
// on one team each poll it, and every 30 seconds runs into Linear's rate limit.
const INTERVAL_SEC = 120;

// What the core last said about the Linear account and each project's link.
export class Linear {
  constructor(cx) {
    this.cx = cx;
    this.who = null; // linear.whoami
    this.teams = []; // linear.teams, once signed in
    this.links = {}; // project id -> its Linear connection, or null
    this.busy = {}; // project id (or "account") -> what is under way
    this.asked = 0;
    this.polling = false;
  }

  // Asks the core again, at most every EVERY ms unless `now`.
  refresh(all, now = false) {
    if (!now && Date.now() - this.asked < EVERY) return;
    this.asked = Date.now();
    this.cx.spawn(async (cx) => {
      try {
        this.who = await call("linear.whoami", {});
        if (this.who.signedIn && !this.teams.length) this.teams = (await call("linear.teams", {})).teams ?? [];
        for (const p of all) {
          const s = await call("integrate.status", { project: p.id });
          this.links[p.id] = (s.connections ?? []).find((c) => c.provider === "linear") ?? null;
        }
      } catch (e) {
        this.who = { signedIn: false, failure: String(e?.message ?? e) };
      }
      cx.notify();
      if (this.who?.waiting) this.poll();
    });
  }

  // While a browser sign-in waits, asks often so the row changes the moment
  // Linear sends the person back.
  poll() {
    if (this.polling) return;
    this.polling = true;
    this.cx.spawn(async (cx) => {
      while (this.polling) {
        await cx.sleep(WAITING_EVERY);
        try {
          this.who = await call("linear.whoami", {});
        } catch (_) {
          break;
        }
        if (!this.who.waiting) break;
      }
      this.polling = false;
      this.teams = [];
      this.asked = 0;
      cx.notify();
    });
  }

  // Runs one core step for a project (or the account), showing it as busy and
  // any refusal as a toast, then asks again.
  act(key, words, all, step) {
    this.busy[key] = words;
    this.cx.notify();
    this.cx.spawn(async (cx) => {
      try {
        const said = await step();
        if (said) run("toast", { title: said, level: "success" });
      } catch (e) {
        run("toast", { title: `${words} did not work`, body: String(e?.message ?? e), level: "error" });
      }
      delete this.busy[key];
      this.refresh(all, true);
      cx.notify();
    });
  }

  signIn(all) {
    this.act("account", "Signing in", all, async () => {
      const started = await call("linear.signIn", {});
      if (started.authorizeUrl) run("browser.open", { url: started.authorizeUrl });
      this.who = started;
      if (started.waiting) this.poll();
      return null;
    });
  }

  // Connects a project to a team, makes this core its syncer and runs the
  // first pass, which only links what is already on both sides.
  connect(p, team, all) {
    this.act(p.id, "Connecting", all, async () => {
      await call("integrate.connect", { project: p.id, provider: "linear", team: team.key, intervalSec: INTERVAL_SEC });
      await call("sync.take", { project: p.id });
      await call("integrate.sync", { project: p.id, provider: "linear" });
      return `${p.name} is connected to ${team.name}`;
    });
  }

  // Maps each status Linear lacks to the state a new team has for it.
  suggest(p, link, missing, all) {
    const team = this.teams.find((t) => t.id === link.settings.team);
    const statuses = { ...link.settings.mapping.statuses };
    for (const s of missing) if (SUGGESTED[s]) statuses[s] = SUGGESTED[s];
    this.act(p.id, "Mapping statuses", all, async () => {
      await call("integrate.connect", {
        project: p.id,
        provider: "linear",
        team: team?.key ?? link.settings.team,
        statuses,
        intervalSec: link.settings.intervalSec ?? INTERVAL_SEC,
      });
      await call("integrate.sync", { project: p.id, provider: "linear" });
      return `${p.name}'s statuses are mapped`;
    });
  }

  // The section's rows: the account, then each project.
  rows(all, row) {
    const t = theme();
    const tok = t.tokens;
    const who = this.who;
    const out = [];
    const account = this.busy.account;
    const tip = "Linear approves the workspace open in your browser, so switch to the one you want before you approve.";
    if (!who) {
      out.push(row("Linear", "Asking the core…", []));
    } else if (who.waiting) {
      out.push(
        row("Waiting for Linear", `Approve Dispatch in the browser tab that opened. ${tip}`, [
          link("linear-open-again", "Open again", () => run("browser.open", { url: who.authorizeUrl })),
        ]),
      );
    } else if (!who.signedIn) {
      const why = who.failure ? `The last sign-in did not finish: ${who.failure}. ` : "";
      out.push(
        row("Linear", `${why}Sign in to keep each project's tasks and its Linear issues in step, both ways. ${tip}`, [
          button("linear-sign-in", account ?? "Sign in to Linear", () => this.signIn(all), { primary: true }),
        ]),
      );
    } else {
      const person = who.person ?? {};
      out.push(
        row(`Signed in as ${person.name ?? "you"}`, `Workspace: ${person.organizationName ?? "Linear"}. Edits you make on the board go to Linear as you.`, [
          link("linear-switch", "Switch workspace", () => this.signIn(all)),
          link("linear-sign-out", "Sign out", () => this.act("account", "Signing out", all, async () => (await call("linear.signOut", {}), "Signed out of Linear"))),
        ]),
      );
    }
    if (!who?.signedIn) return out;

    for (const p of all) {
      const link_ = this.links[p.id];
      const busy = this.busy[p.id];
      if (link_ === undefined) {
        out.push(row(p.name, "Asking the core…", []));
        continue;
      }
      if (link_ === null) {
        const controls = busy
          ? [div().text_size(px(t.text.small)).text_color(tok.muted).child(`${busy}…`)]
          : this.teams.map((team) => chip(`linear-connect-${p.id}-${team.key}`, this.teams.length === 1 ? `Connect to ${team.name}` : team.key, () => this.connect(p, team, all), { small: true }));
        out.push(row(p.name, "Not connected to Linear.", controls));
        continue;
      }
      const team = this.teams.find((x) => x.id === link_.settings.team);
      const last = link_.last ?? {};
      const missing = [...new Set((link_.unmapped ?? []).filter((u) => u.field === "status" && u.direction === "push").map((u) => u.value))];
      const errors = [...(last.errors ?? []), ...(last.containers?.errors ?? [])];
      const words = [`${team?.name ?? "A Linear team"}${link_.lastMs ? `, synced ${ago(link_.lastMs)}` : ", not synced yet"}.`];
      if (link_.problem) words.push(link_.problem);
      if (errors.length) words.push(`Last pass: ${errors[0]}${errors.length > 1 ? ` (and ${errors.length - 1} more)` : ""}`);
      if (missing.length) words.push(`No Linear state for ${missing.join(", ")}.`);
      const controls = busy
        ? [div().text_size(px(t.text.small)).text_color(tok.muted).child(`${busy}…`)]
        : [
            ...(missing.some((s) => SUGGESTED[s]) ? [chip(`linear-map-${p.id}`, "Use suggested mapping", () => this.suggest(p, link_, missing, all), { small: true, primary: true })] : []),
            link(`linear-sync-${p.id}`, "Sync now", () => this.act(p.id, "Syncing", all, async () => (await call("integrate.sync", { project: p.id, provider: "linear" }), null))),
            link(`linear-import-${p.id}`, "Import issues", () =>
              this.act(p.id, "Importing", all, async () => {
                const r = await call("linear.import", { project: p.id });
                return `Imported ${r.createdLocal ?? 0} issues into ${p.name}`;
              }),
            ),
            link(`linear-disconnect-${p.id}`, "Disconnect", () =>
              this.act(p.id, "Disconnecting", all, async () => (await call("integrate.disconnect", { project: p.id, provider: "linear" }), `${p.name} is no longer synced`)),
            ),
          ];
      out.push(row(p.name, words.join(" "), controls));
    }
    return out;
  }
}
