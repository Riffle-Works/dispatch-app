// The Overseer's tool calls in a person's words, as the GPUI mod said them
// (`step` in defaults/lib/ui.js). Lookups read the board and change nothing, so
// a run of them folds into one quiet "Checked N things". Pure, for node --test.

/** Each tool's phrase, and whether it only reads. */
const TOOLS: Record<string, { says: string; reads?: true }> = {
  overseer_attention: { says: 'Checked what needs you', reads: true },
  overseer_status: { says: 'Looked at how the work stands', reads: true },
  overseer_projects: { says: 'Looked at the projects', reads: true },
  overseer_files: { says: "Read the project's files", reads: true },
  overseer_cost: { says: 'Checked the spend', reads: true },
  overseer_actions: { says: 'Looked at its queued actions', reads: true },
  overseer_collisions: { says: "Checked for agents in each other's way", reads: true },
  overseer_grants: { says: 'Looked at what it may do', reads: true },
  overseer_reports: { says: "Read the agents' reports", reads: true },
  overseer_stuck: { says: 'Looked for stuck work', reads: true },
  overseer_create_plan: { says: 'Planned' },
  overseer_create_task: { says: 'Made a task' },
  overseer_edit_task: { says: 'Edited a task' },
  overseer_dispatch: { says: 'Dispatched' },
  overseer_message_run: { says: 'Wrote to an agent' },
  overseer_answer: { says: 'Answered' },
  overseer_act: { says: 'Carried out an action' },
  overseer_send_as_person: { says: 'Sent a message for you' },
  overseer_ask: { says: 'Asked a project' },
};

/** A tool's entry, only from TOOLS' own keys (`constructor` is no tool). */
const entry = (name: string) => {
  const k = name.replace(/^mcp__.+?__/, '');
  return Object.hasOwn(TOOLS, k) ? TOOLS[k] : undefined;
};

/** A tool's bare name: no `mcp__<server>__` and no `overseer_`. */
const bare = (name: string) => name.replace(/^mcp__.+?__/, '').replace(/^overseer_/, '');

/** A tool call as a person reads it: its phrase, else its name in words. */
export function toolPhrase(name: string): string {
  const known = entry(name);
  if (known) return known.says;
  const words = bare(name).replace(/[_.]+/g, ' ').trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : 'Used a tool';
}

/** Whether a tool only looks things up. Unknown tools count as doing something. */
export const toolReads = (name: string) => entry(name)?.reads === true;

/** A row of steps in one line: what it did, in order and said once each, then
 *  its lookups as one count. Refused steps (`failed`) say so on their own. */
export function stepsLine(steps: { name: string; failed: boolean }[]): {
  did: string[];
  failed: string[];
  checked: string | null;
  all: string;
} {
  const did: string[] = [];
  const failed: string[] = [];
  const reads: string[] = [];
  for (const s of steps) {
    const p = toolPhrase(s.name);
    const into = s.failed ? failed : toolReads(s.name) ? reads : did;
    if (!into.includes(p)) into.push(p);
  }
  const checked = reads.length === 0 ? null : reads.length === 1 ? reads[0] : `Checked ${reads.length} things`;
  const all = [...did, ...failed.map((f) => `${f} (not allowed)`), ...reads].join(', ');
  return { did, failed, checked, all };
}
