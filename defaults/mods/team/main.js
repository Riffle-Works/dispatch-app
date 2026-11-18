// Team: what your coworkers' agents are doing in the projects you share.
// One card per coworker (from `team.members`, else their sessions grouped
// by who runs them): who they are, whether they are around, and their live
// sessions with the latest thing each did. Per session: Follow (its run's
// log, live), Open task, Message (to their agent, `message.send`) and Note
// on task (`task.comment`, which reaches them through the shared board).
// Their core runs their agents: this view watches and writes, never
// takes over.

import { View, div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState } from "gpui-base";
import { tasks, runLog, args, core, theme, px, run, call, Mark } from "dispatch";
import { button, link, status, dot, badge, ago, lasted, initials, teamOf, TeamMail, undelivered, refusal, plain, viewControls } from "./ui.js";
import { teammates, members, inbox, send } from "./source.js";

// Presence words, and the tone each is drawn in (offline is a hollow dot).
const PRESENCE = { online: "done", away: "idle", offline: "none" };

// The longest latest-step line, in characters.
const LATEST = 160;

export default class Team extends View {
  init(_props, cx) {
    this.cx = cx;
    this.open = null; // {id, kind: "message" | "note"}: the inline box shown
    this.said = {}; // session id -> {ok, text}: what the last send came to
    this.earlier = new Set(); // cards whose "Earlier today" is unfolded
    this.handled = null; // the session id last opened with
    this.mail = new TeamMail(cx, inbox); // what teammates wrote to you
    // One box per kind, shown under one session at a time.
    this.boxes = {
      message: InputState.new({ placeholder: "Write to their agent, then Enter" }),
      note: InputState.new({ placeholder: "A note on the task, then Enter" }),
    };
    for (const b of Object.values(this.boxes)) b.on("submit", (_, cx) => this.send(cx));
  }

  // Shows the inline box of `kind` under session `s`, or hides it.
  toggle(s, kind, cx) {
    const same = this.open?.id === s.id && this.open.kind === kind;
    this.open = same ? null : { id: s.id, kind, session: s };
    this.boxes[kind].set_value("");
    delete this.said[s.id];
    cx.notify();
  }

  // Sends what the box holds: a message to the session's agent, or a note
  // on its task. Says how it went under the session; a refusal also toasts.
  send(cx) {
    const at = this.open;
    if (!at) return;
    const box = this.boxes[at.kind];
    const text = box.value().trim();
    if (!text) return;
    const s = at.session;
    const who = s.who ?? "their";
    const t = taskOf(s);
    this.cx.spawn(async (cx) => {
      try {
        if (at.kind === "note") {
          await call("task.comment", { project: t.project, id: t.id, text });
          this.said[s.id] = { ok: true, text: `Noted on the task. It reaches ${s.who ?? "them"} through the shared board.` };
        } else {
          await send({ to: [s.address], body: text });
          this.said[s.id] = { ok: true, text: `Sent to ${who === "their" ? "their" : `${who}'s`} agent.` };
        }
        this.open = null;
        box.set_value("");
      } catch (e) {
        const why = refusal(e);
        const behind = /needs to update Dispatch/.test(why);
        this.said[s.id] = { ok: false, text: behind ? why : `Not sent: ${why}` };
        run("toast", { title: behind ? why.split(".")[0] : at.kind === "note" ? "The note was not added" : "The message was not sent", body: why, level: "error" });
      }
      cx.notify();
    });
    cx.notify();
  }

  render(cx) {
    const t = theme();
    const tok = t.tokens;
    const size = t.text;
    const root = v_flex().size_full().bg(tok.panel).text_color(tok.text).text_size(px(size.body));
    const theirs = core().state === "connected" ? teammates() : [];
    const team = core().state === "connected" ? teamOf(this, members) : {};
    const mail = core().state === "connected" ? this.mail.list() : [];
    const people = gather(theirs, team, mail);
    // What you sent them that their core refused, by person and session.
    const lost = core().state === "connected" ? this.mail.failed(people.flatMap((p) => p.addresses)) : [];
    for (const p of people) p.lost = lost.filter((x) => p.addresses.includes(x.delivery.recipient));
    const live = theirs.filter((s) => s.state !== "ended").length;

    // Opened from Coming in with a session: its message box.
    const asked = args("team");
    if (asked?.session && asked.session !== this.handled) {
      this.handled = asked.session;
      const s = theirs.find((x) => x.id === asked.session);
      if (s) this.open = { id: s.id, kind: "message", session: s };
    }

    root.child(
      h_flex()
        .flex_none()
        .h(px(46))
        .px(px(16))
        .gap(px(10))
        .items_center()
        .border_b_1()
        .border_color(tok.hairline)
        .child(div().font_weight(600).child("Team"))
        .child(div().text_size(px(size.small)).text_color(tok.muted).child(people.length ? `${live} live` : ""))
        .child(div().flex_1())
        .child(viewControls("team-")),
    );
    const page = v_flex().id("team-page").flex_1().min_h(0).overflow_y_scroll().px(px(24)).py(px(16)).gap(px(12));
    if (!people.length) {
      page.child(this.empty(t));
      return root.child(page);
    }
    page.child(
      div()
        .max_w(px(760))
        .text_size(px(size.small))
        .line_height(1.45)
        .text_color(tok.muted)
        .child("Messages go to a teammate's agent and notes onto the shared board. Their core runs their agents: you can follow and write, not take over."),
    );
    if (this.mail.said?.ok) page.child(this.mail.feedback(t));
    if (team.missing) page.child(div().text_size(px(size.small)).text_color(tok.muted).child("Who is online shows once your core can list the team."));
    for (const p of people) page.child(this.card(p, t));
    return root.child(page);
  }

  // No teammates yet: how to get some.
  empty(t) {
    const tok = t.tokens;
    return v_flex()
      .max_w(px(560))
      .gap(px(8))
      .py(px(8))
      .child(div().font_weight(500).child("No teammates yet"))
      .child(
        div()
          .text_color(tok.muted)
          .line_height(1.45)
          .child("Share a project with your team (`dispatch-core project share --team <team>`) and your coworkers' agents show up here as they work."),
      )
      .child(h_flex().gap(px(6)).child(link("team-settings", "Open Settings", () => run("panel.show", { mod: "settings" }), { accent: true })));
  }

  // One coworker: avatar, name and presence, their live sessions, and the
  // ones that ended today folded under "Earlier today".
  card(p, t) {
    const tok = t.tokens;
    const size = t.text;
    const card = v_flex().id(`team-card-${p.key}`).max_w(px(860)).rounded(px(t.radius.panel)).border_1().border_color(tok.hairline).overflow_hidden();
    const [word, since] = presence(p);
    card.child(
      h_flex()
        .h(px(48))
        .px(px(12))
        .gap(px(10))
        .items_center()
        .child(
          div()
            .flex_none()
            .size(px(26))
            .flex()
            .items_center()
            .justify_center()
            .rounded(px(13))
            .bg(tok.raised)
            .border_1()
            .border_color(tok.hairlineStrong)
            .text_size(px(10))
            .font_weight(600)
            .child(initials(p.name)),
        )
        .child(div().font_weight(600).child(p.name))
        .child(
          h_flex()
            .gap(px(6))
            .items_center()
            .child(dot(PRESENCE[word] ?? "idle"))
            .child(div().text_size(px(size.small)).text_color(word === "online" ? t.tones.done.ink : tok.textSoft).child(word)),
        )
        .child(div().text_size(px(size.small)).text_color(tok.muted).child(since))
        .child(div().flex_1())
        .child(badge(p.live.length, null)),
    );
    for (const x of p.lost.filter((x) => ![...p.live, ...p.today].some((s) => s.address === x.delivery.recipient))) {
      card.child(div().px(px(12)).py(px(6)).border_t_1().border_color(tok.hairline).child(undelivered(x, t)));
    }
    for (const m of p.mail) card.child(div().px(px(12)).border_t_1().border_color(tok.hairline).child(this.mail.view(m, t)));
    if (!p.live.length) card.child(div().px(px(12)).pb(px(10)).text_size(px(size.small)).text_color(tok.muted).child("No agents working right now."));
    for (const s of p.live) card.child(this.session(s, p, t));
    if (p.today.length) {
      const unfolded = this.earlier.has(p.key);
      card.child(
        h_flex()
          .id(`team-earlier-${p.key}`)
          .relative()
          .h(px(28))
          .px(px(12))
          .gap(px(8))
          .items_center()
          .border_t_1()
          .border_color(tok.hairline)
          .cursor_pointer()
          .text_size(px(size.small))
          .text_color(tok.textSoft)
          .hover((el) => el.bg(tok.raised))
          .on_click((_, cx) => {
            if (unfolded) this.earlier.delete(p.key);
            else this.earlier.add(p.key);
            cx.notify();
          })
          .child(div().child("Earlier today"))
          .child(div().text_color(tok.muted).child(String(p.today.length)))
          .child(div().flex_1())
          .child(div().text_color(tok.accentInk).child(unfolded ? "Hide" : "Show"))
          .child(Mark.new(`team-earlier-${p.key}`)),
      );
      if (unfolded) for (const s of p.today) card.child(this.session(s, p, t));
    }
    return card;
  }

  // One session: its task, state, client and age, the latest thing it did,
  // what you can do with it, and the inline box when one is open.
  session(s, p, t) {
    const tok = t.tokens;
    const size = t.text;
    const task = taskOf(s);
    const ended = s.state === "ended";
    const title = task?.fields?.title ?? s.label ?? s.client ?? s.id;
    const meta = h_flex().gap(px(10)).items_center().text_size(px(size.small)).text_color(tok.muted);
    meta.child(status(s.state ?? "idle", { label: s.state ?? "no status" }));
    if (p.mail.some((m) => m.from === s.address)) meta.child(div().text_color(t.tones.signal.ink).child("waiting on you"));
    else if (s.state === "blocked") meta.child(div().min_w(0).truncate().child(`waiting on ${waitingOn(s)}`));
    meta.child(div().flex_1());
    if (s.client) meta.child(div().flex_none().font_family(t.fonts.mono).child(s.client));
    meta.child(div().flex_none().child(ended ? `ran ${lasted(s.startedAtMs, s.endedAtMs)}` : `${lasted(s.startedAtMs)}`));
    const row = v_flex().id(`team-session-${s.id}`).px(px(12)).py(px(8)).gap(px(4)).border_t_1().border_color(tok.hairline);
    row.child(h_flex().gap(px(8)).items_center().child(div().flex_1().min_w(0).truncate().font_weight(500).child(title)));
    row.child(meta);
    const said = s.run && !ended ? latest(s.run, s.who) : null;
    if (said) row.child(div().min_w(0).truncate().text_size(px(size.small)).text_color(tok.textSoft).child(said));
    const acts = h_flex().gap(px(2)).items_center().ml(px(-6));
    if (s.run) acts.child(link(`team-follow-${s.id}`, "Follow", () => run("run.open", { run: s.run })));
    if (task) acts.child(link(`team-task-${s.id}`, "Open task", () => run("task.open", { project: task.project, id: task.id })));
    if (!ended && s.address) acts.child(link(`team-message-${s.id}`, "Message", (_, cx) => this.toggle(s, "message", cx), { accent: this.open?.id === s.id && this.open.kind === "message" }));
    if (task) acts.child(link(`team-note-${s.id}`, "Note on task", (_, cx) => this.toggle(s, "note", cx), { accent: this.open?.id === s.id && this.open.kind === "note" }));
    row.child(acts);
    if (this.open?.id === s.id) row.child(this.inline(s, t));
    for (const x of p.lost.filter((x) => x.delivery.recipient === s.address)) row.child(undelivered(x, t));
    const r = this.said[s.id];
    if (r) row.child(div().text_size(px(size.small)).text_color(r.ok ? t.tones.done.ink : t.tones.failure.ink).child(r.text));
    return row;
  }

  // The box under a session: one line, Send, and where it goes.
  inline(s, t) {
    const tok = t.tokens;
    const note = this.open.kind === "note";
    const who = s.who ?? "your teammate";
    return v_flex()
      .gap(px(4))
      .pt(px(4))
      .child(
        h_flex()
          .gap(px(6))
          .items_center()
          .child(
            div()
              .id("team-box")
              .relative()
              .flex_1()
              .min_w(0)
              .px(px(10))
              .py(px(4))
              .rounded(px(t.radius.control))
              .border_1()
              .border_color(tok.control ?? tok.hairlineStrong)
              .bg(tok.base)
              .child(Input.new(this.boxes[this.open.kind]))
              .child(Mark.new("team-box")),
          )
          .child(button("team-send", note ? "Add note" : "Send", (_, cx) => this.send(cx), { small: true, primary: true }))
          .child(link("team-cancel", "Cancel", (_, cx) => this.toggle(s, this.open.kind, cx))),
      )
      .child(
        div()
          .text_size(px(t.text.small))
          .text_color(tok.muted)
          .child(note ? `Adds a note on the task; ${who} sees it on the shared board.` : `Goes to ${who}'s agent as a message. Their core runs it; you cannot take it over.`),
      );
  }
}

// A session's task, from the board, or null.
function taskOf(s) {
  return s.task ? (tasks().find((x) => x.id === s.task) ?? null) : null;
}

// Whom a blocked teammate's session waits on, in words: a name, never an
// id (the core may say a message's id when it asked a question).
function waitingOn(s) {
  const w = String(s.waitingOn ?? "").replace(/^human:/, "");
  if (!w || /^(?:m|g|d)-[0-9a-f]{6,}$/.test(w) || /^agent:/.test(w)) return `${s.who ?? "their person"}'s answer`;
  return w;
}

// The latest thing a run did, as one line: its log's last entry with words.
function latest(id, who) {
  const entries = runLog(id)?.entries ?? [];
  for (let i = entries.length - 1; i >= 0; i--) {
    const text = plain(entries[i].text, who);
    if (text) return text.length > LATEST ? `${text.slice(0, LATEST - 1)}…` : text;
  }
  return null;
}

// Coworkers with their sessions and what they wrote to you. From the team
// list when the core has one (every device not yours, a person's devices
// together by name, each with a card), else from the sessions and mail by
// who sent them. Ended sessions older than today are left
// out. Those with live sessions come first, then by name.
function gather(theirs, team, mail) {
  const people = new Map();
  const byDevice = new Map();
  const person = (key, name) => {
    if (!people.has(key)) people.set(key, { key: slug(key), name, presence: null, live: [], today: [], mail: [], lost: [], addresses: [], seenMs: 0 });
    return people.get(key);
  };
  for (const tm of team.teams ?? []) {
    for (const d of tm.devices ?? []) {
      if (d.me) continue;
      const name = d.name || d.id;
      const p = person(name, name);
      byDevice.set(d.id, p);
      p.addresses.push(`human:${d.id}`);
      if (d.presence && rank(d.presence.state) > rank(p.presence?.state)) p.presence = d.presence;
    }
  }
  const midnight = new Date().setHours(0, 0, 0, 0);
  for (const s of theirs) {
    const name = s.who || (s.machine ? `on ${s.machine}` : "A teammate");
    const p = byDevice.get(s.device) ?? person(name, name);
    if (s.address) p.addresses.push(s.address);
    p.seenMs = Math.max(p.seenMs, s.endedAtMs ?? Date.now(), s.startedAtMs ?? 0);
    if (s.state !== "ended") p.live.push(s);
    else if ((s.endedAtMs ?? s.startedAtMs ?? 0) >= midnight) p.today.push(s);
  }
  for (const m of mail) {
    const device = String(m.from).replace(/^(agent|human):/, "").split("/")[0];
    (byDevice.get(device) ?? person(m.who, m.who)).mail.push(m);
  }
  for (const p of people.values()) {
    p.live.sort((a, b) => (b.startedAtMs ?? 0) - (a.startedAtMs ?? 0));
    p.today.sort((a, b) => (b.endedAtMs ?? 0) - (a.endedAtMs ?? 0));
  }
  const busy = (p) => (p.mail.length > 0) * 2 + (p.live.length > 0);
  return [...people.values()].sort((a, b) => busy(b) - busy(a) || a.name.localeCompare(b.name));
}

// How present a presence state is, for picking a person's best device.
function rank(state) {
  return { online: 3, away: 2, offline: 1 }[state] ?? 0;
}

// A person's presence word and since when: from the team list, else from
// their sessions (working now, or last seen).
function presence(p) {
  if (p.presence?.state) return [p.presence.state, p.presence.sinceMs ? `for ${lasted(p.presence.sinceMs)}` : ""];
  if (p.live.length) return ["online", "agents working"];
  return ["offline", p.seenMs ? `last seen ${ago(p.seenMs)}` : ""];
}

// A name as an id piece.
function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-");
}
