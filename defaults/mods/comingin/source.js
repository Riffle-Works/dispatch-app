// Where Coming in reads your mail from: the inbox (`message.inbox`, with its params). A copy
// of this mod can swap this file to show it over other data.

import { call } from "dispatch";

export function inbox(params) {
  return call("message.inbox", params);
}
