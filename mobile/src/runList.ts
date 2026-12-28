import type { Run } from './core';
import { type CoreClient, CoreError } from './rpc';

// The one read of every run, for the lists, the notifications and the
// background check. In full, a year of runs is tens of megabytes: minutes on
// a slow network, and past what the relay carries in one message. So the
// core is asked for them in brief (what a list shows; a run's own screen
// reads the rest with `run.get`). A core from before briefs refuses the
// word: it is asked for whole runs then, and not in brief again until the
// link to it is a new one, as it cannot have been updated before that.

/** JSON-RPC's code for parameters a method does not take. */
const INVALID_PARAMS = -32602;

/** The clients whose core refused briefs, and on which of their links. */
const refused = new WeakMap<CoreClient, number>();

/** Every run on the Mac, oldest first. */
export async function listRuns(client: CoreClient): Promise<Run[]> {
  const link = client.links;
  if (refused.get(client) !== link)
    try {
      const { briefs, runs } = await client.call('run.list', {
        all: true,
        brief: true,
      });
      return briefs ?? runs;
    } catch (error) {
      if (!(error instanceof CoreError) || error.code !== INVALID_PARAMS)
        throw error;
      refused.set(client, link);
    }
  return (await client.call('run.list', { all: true })).runs;
}
