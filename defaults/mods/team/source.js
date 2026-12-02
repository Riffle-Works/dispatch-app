// Where the Team view reads the team from: teammates' sessions (the ones the
// app marks `remote`), who is on each team, your mail (`message.inbox`
// with its params), and where a message to a teammate goes. A copy of this mod can swap
// this file to show the view over other data.

import { sessions, call } from "dispatch";

export function teammates() {
  return sessions().filter((s) => s.remote === true);
}

export function members() {
  return call("team.members", {});
}

export function inbox(params) {
  return call("message.inbox", params);
}

export function send(params) {
  return call("message.send", params);
}
