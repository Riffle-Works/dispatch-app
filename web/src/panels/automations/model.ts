// Automations in words: what starts one, what it may do without asking, and
// what a firing did. Pure, so `model.test.mjs` runs it under `node --test`.

/** What starts an automation, as `automation.set` takes it. */
export type Trigger = { on: string; cron?: string; to?: string; channel?: string };

/** The triggers a person picks from, in the order the form lists them. */
export const TRIGGERS: { on: string; label: string }[] = [
  { on: 'schedule', label: 'On a schedule' },
  { on: 'task.created', label: 'A task is created' },
  { on: 'task.triage', label: 'A task enters triage' },
  { on: 'task.status', label: 'A task changes status' },
  { on: 'pr.opened', label: 'A pull request opens' },
  { on: 'pr.reviewComment', label: 'A review comment arrives' },
  { on: 'pr.merged', label: 'A pull request merges' },
  { on: 'slack.message', label: 'A Slack message arrives' },
];

/** The Overseer actions a grant names (`overseer.grant`), in words. */
export const GRANTS: { kind: string; label: string }[] = [
  { kind: 'edit-task', label: 'Edit tasks' },
  { kind: 'create-task', label: 'Create tasks' },
  { kind: 'create-plan', label: 'Create plans' },
  { kind: 'requeue', label: 'Requeue tasks' },
  { kind: 'reassign', label: 'Reassign tasks' },
  { kind: 'split', label: 'Split tasks' },
  { kind: 'dispatch', label: 'Dispatch tasks' },
  { kind: 'start-run', label: 'Start runs' },
  { kind: 'dispatch-milestone', label: 'Dispatch milestones' },
  { kind: 'send-back', label: 'Send runs back' },
  { kind: 'message-run', label: 'Message runs' },
  { kind: 'send-as-person', label: 'Send as you' },
  { kind: 'clean-worktrees', label: 'Clean worktrees' },
];

export function grantWord(kind: string): string {
  return GRANTS.find((g) => g.kind === kind)?.label ?? kind.replace(/-/g, ' ');
}

/** The grants in words, or what having none means. */
export function grantsWords(kinds: string[]): string {
  return kinds.length ? kinds.map(grantWord).join(', ') : 'Asks before every action';
}

const pad = (n: number) => String(n).padStart(2, '0');

/** A five-field cron (UTC) in words, for the shapes people write; others as is. */
export function cronWords(cron: string): string {
  const f = cron.trim().split(/\s+/);
  if (f.length !== 5) return cron;
  const [min, hour, dom, mon, dow] = f;
  const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : null);
  const m = num(min);
  const h = num(hour);
  if (m !== null && hour === '*' && dom === '*' && mon === '*' && dow === '*')
    return m === 0 ? 'Hourly' : `Hourly at :${pad(m)}`;
  if (m === null || h === null || dom !== '*' || mon !== '*') return `${cron} UTC`;
  const at = `${pad(h)}:${pad(m)} UTC`;
  if (dow === '*') return `Daily at ${at}`;
  if (dow === '1-5') return `Weekdays at ${at}`;
  const days = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
  const d = num(dow);
  return d !== null && d <= 7 ? `${days[d % 7]} at ${at}` : `${cron} UTC`;
}

/** What starts it, in words. */
export function triggerWords(t: unknown): string {
  const x = (t ?? {}) as Trigger;
  switch (x.on) {
    case 'schedule':
      return x.cron ? cronWords(x.cron) : 'On a schedule';
    case 'task.status':
      return x.to ? `A task moves to ${x.to}` : 'A task changes status';
    case 'slack.message':
      return x.channel ? `A Slack message in ${x.channel}` : 'A Slack message arrives';
    default:
      return TRIGGERS.find((k) => k.on === x.on)?.label ?? 'Unknown trigger';
  }
}

/** The form's fields as the trigger `automation.set` takes; null while one it
 *  needs is empty. */
export function triggerOf(on: string, extra: string): Trigger | null {
  const v = extra.trim();
  switch (on) {
    case 'schedule':
      return v.split(/\s+/).length === 5 ? { on, cron: v } : null;
    case 'task.status':
      return v ? { on, to: v } : { on };
    case 'slack.message':
      return v ? { on, channel: v } : null;
    default:
      return TRIGGERS.some((k) => k.on === on) ? { on } : null;
  }
}

/** The trigger's one free field (cron, status, channel), for the form. */
export function triggerExtra(t: unknown): string {
  const x = (t ?? {}) as Trigger;
  return x.cron ?? x.to ?? x.channel ?? '';
}

/** A turn's cost as a word: people compare firings, not cents. */
export function costWord(usd: number): string | null {
  if (!(usd > 0)) return null;
  if (usd < 0.25) return 'Low cost';
  if (usd < 2) return 'Medium cost';
  return 'High cost';
}

export type Step = { action: string; kind: string; summary: string; state: string; outcome?: string | null };
export type Firing = {
  id: string;
  why: string;
  dry: boolean;
  manual: boolean;
  state: string;
  error?: string | null;
  atMs: number;
  changed: Step[];
  asked: Step[];
  planned: Step[];
  costUsd: number;
};

/** A firing's state in one word. */
export function firingState(f: Pick<Firing, 'state' | 'dry'>): string {
  if (f.state === 'starting' || f.state === 'running') return 'Running';
  if (f.state === 'failed') return 'Failed';
  return f.dry ? 'Dry run' : 'Done';
}

/** What a step's state means to the person, when it isn't plain "done". */
export function stepState(state: string): string | null {
  switch (state) {
    case 'queued':
      return 'Waiting on you';
    case 'denied':
      return 'Declined';
    case 'failed':
      return 'Failed';
    default:
      return null;
  }
}

/** A firing's sections, leaving out the empty ones. */
export function sections(f: Firing): { title: string; steps: Step[] }[] {
  return [
    { title: 'Changed', steps: f.changed },
    { title: 'Asked you', steps: f.asked },
    { title: 'Would do', steps: f.planned },
  ].filter((s) => s.steps.length > 0);
}

/** The tasks and runs each action touched (`overseer.actions`), by action. */
export type Touched = ReadonlyMap<string, { tasks: string[]; runs: string[] }>;
export function touched(actions: { id: string; tasks: string[]; runs: string[] }[]): Touched {
  return new Map(actions.map((a) => [a.id, { tasks: a.tasks, runs: a.runs }]));
}

/** What gates an automation until this machine approves it as it stands. */
type Gated = { approved: boolean };

/** Switching it on, or running it for real, waits on approval: either would
 *  write it through `automation.set`/`run` without the person reading it. */
export function canSwitch(a: Gated): boolean {
  return a.approved;
}
export const canRun = canSwitch;

/** What approving sends: the fingerprint of the version on screen, so a
 *  change made since is refused rather than approved unread. */
export function approveParams(
  project: string,
  shown: { id: string; fingerprint: string }
): { project: string; automation: string; fingerprint: string } {
  return { project, automation: shown.id, fingerprint: shown.fingerprint };
}

/** Triggers whose text other people write: their words reach its turn. */
const OPEN_TRIGGERS: Record<string, string> = {
  'slack.message': 'Anyone who can post in this channel can steer it.',
  'pr.reviewComment': 'Anyone who can comment on a pull request can steer it.',
  'pr.opened': 'Anyone who can open a pull request can steer it.',
  'task.created': 'Anyone who can create a task can steer it.',
};

/** Grants that act outside the board or start agents. */
export const STRONG_GRANTS = [
  'send-as-person',
  'start-run',
  'dispatch',
  'message-run',
  'send-back',
  'clean-worktrees',
];

/** The one warning a trigger fed by other people's text earns when paired
 *  with a strong grant; saving it then takes a second confirm. */
export function steerWarning(on: string, grants: string[]): string | null {
  const open = OPEN_TRIGGERS[on];
  return open && grants.some((g) => STRONG_GRANTS.includes(g)) ? open : null;
}
