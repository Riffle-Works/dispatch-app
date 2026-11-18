// Where the Team view reads the team from: teammates' sessions (the ones the
// app marks `remote`), who is on each team, and your unread mail. A copy of this mod can swap
// this file to show the view over other data.

import { sessions, call } from "dispatch";

export function teammates() {
  return sessions().filter((s) => s.remote === true);
}

export function members() {
  return call("team.members", {});
}

export function inbox() {
  return call("message.inbox", { limit: 100 });
}
