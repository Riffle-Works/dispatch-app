// Where Coming in reads your mail from: the inbox's unread messages. A copy
// of this mod can swap this file to show it over other data.

import { call } from "dispatch";

export function inbox() {
  return call("message.inbox", { limit: 100 });
}
