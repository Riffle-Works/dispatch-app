// Where the run view finds a run: this core's runs, then teammates'
// sessions (a teammate's run is read through its session). A copy of this
// mod can swap this file to show it over other data.

import { runs, sessions } from "dispatch";

export function localRuns() {
  return runs({});
}

export function teammates() {
  return sessions().filter((s) => s.remote === true);
}
