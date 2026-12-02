// Where Threads reads from: your mail (`message.inbox`, with its params),
// and the teammates whose undelivered mail it looks for. A copy of this
// mod can swap this file to show it over other data.

import { sessions, call } from "dispatch";

export function inbox(params) {
  return call("message.inbox", params);
}

export function teammates() {
  return sessions().filter((s) => s.remote === true);
}

export function members() {
  return call("team.members", {});
}
