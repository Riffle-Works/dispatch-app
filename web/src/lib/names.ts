// What a person reads instead of ids: a task by its key and title, a project
// by its name, a session by its task or by its program, folder and label, a
// gate by what its tool wants to do. Pure, so node --test covers it.

export type NamedTask = { id: string; key?: string | null; fields?: Record<string, unknown> };
export type NamedSession = {
  id: string;
  client?: string | null;
  label?: string | null;
  cwd?: string | null;
  purpose?: string | null;
  status?: { message?: string | null } | null;
};

const CLIENTS: Record<string, string> = {
  'claude-code': 'Claude Code',
  'claude-ai': 'Claude',
  claude: 'Claude Code',
  codex: 'Codex',
};

/** An agent program's name as people say it. */
export const clientName = (c?: string | null) =>
  c ? (CLIENTS[c] ?? c.replace(/[-_]/g, ' ').replace(/^./, (x) => x.toUpperCase())) : null;

/** The last part of a folder. */
export const folderName = (p?: string | null) =>
  p ? (p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? null) : null;

/** `APP-3 Edit every field`, or whichever half is known. */
export function taskName(key?: string | null, title?: string | null): string | null {
  const t = [key, title].filter((x) => x && String(x).trim() !== '').join(' ');
  return t === '' ? null : t;
}

/** A task from the list, by key and title. */
export const nameOfTask = (t: NamedTask) =>
  taskName(t.key ?? null, typeof t.fields?.title === 'string' ? t.fields.title : null) ?? 'Untitled';

/** A session by what it is: the task it holds (`task`, its key and title),
 *  else what it says it does, else its project's name, else its folder, else
 *  its program. Never its id. */
export function sessionName(s: NamedSession, more?: { task?: string | null; project?: string | null }): string {
  const said = s.purpose || s.label || s.status?.message || null;
  return (
    more?.task ||
    said ||
    more?.project ||
    folderName(s.cwd) ||
    clientName(s.client) ||
    'A session'
  );
}

/** What a gate's tool wants to do: the whole command, `Edit src/a.ts`. Never
 *  cut, since all of it is what the person approves. */
export function gateSays(tool?: string | null, text?: string | null): string {
  const t = (text ?? '').trim();
  switch (tool) {
    case 'Bash':
      return t ? t : 'A command';
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookEdit':
      return t ? `Edit ${t}` : 'Edit a file';
    case 'Write':
      return t ? `Write ${t}` : 'Write a file';
    case 'Read':
      return t ? `Read ${t}` : 'Read a file';
    case 'WebFetch':
      return t ? `Fetch ${t}` : 'Fetch a page';
    case 'WebSearch':
      return t ? `Search the web for ${t}` : 'Search the web';
    case undefined:
    case null:
    case '':
      return t ? t : 'Asks for your approval';
    default:
      return t
        ? `Use ${tool.replace(/^mcp__[^_]+__/, '')}: ${t}`
        : `Use ${tool.replace(/^mcp__[^_]+__/, '')}`;
  }
}

/** Whether a gate's text reads as a command or path worth showing in code. */
export const isCode = (tool?: string | null) =>
  tool === 'Bash' || tool === 'Edit' || tool === 'Write' || tool === 'Read' || tool === 'MultiEdit';

/** A choice word as a button says it: `approve-session` → `Approve for session`. */
export function choiceLabel(c: string): string {
  if (c === 'approve-session') return 'Approve for session';
  if (c === 'send-back') return 'Send back';
  if (c === 'retry') return 'Try again';
  // Only an agent out of usage offers it: the run is already stopped.
  if (c === 'stop') return 'Leave stopped';
  return (c[0]?.toUpperCase() ?? '') + c.slice(1).replace(/[-_]/g, ' ');
}

/** The same word where the kind of item makes it plainer. */
export function answerLabel(kind: string, c: string): string {
  if (kind === 'security' && c === 'send-back') return 'Send back to fix';
  if (kind === 'departure') return c === 'approve' ? 'Remove access' : c === 'deny' ? 'Keep' : choiceLabel(c);
  return choiceLabel(c);
}

const DONE: Record<string, string> = {
  approve: 'approved',
  'approve-session': 'approved for the session',
  deny: 'denied',
  retry: 'tried again',
  stop: 'left stopped',
  dismiss: 'dismissed',
  land: 'landed',
  'send-back': 'sent back',
};

/** What an answer did, said after the fact: `approved`, `sent back`. */
export const choiceDone = (c: string): string => DONE[c] ?? choiceLabel(c).toLowerCase();

/** What each kind of waiting item is called. */
export const KIND_LABEL: Record<string, string> = {
  gate: 'Approval',
  question: 'Question',
  review: 'Ready to land',
  failed: 'Failed',
  interrupted: 'Interrupted',
  'usage-limit': 'Out of usage',
  'checks-failed': 'Checks failed',
  unfinished: 'Not finished',
  security: 'Security issues',
  pr: 'Pull request',
  'pr-feedback': 'Review comments',
  'pr-moved': 'Pull request changed',
  landed: 'Landed',
  closed: 'Pull request closed',
  'milestone-task': 'Task changed',
  departure: 'Left the team',
  request: 'Task request',
  connection: 'Teammate’s agent',
  session: 'Session',
};

/** What happened, after a name, for each kind: `APP-3 Edit every field failed`. */
export const KIND_VERB: Record<string, string> = {
  gate: 'needs approval',
  question: 'asks',
  review: 'ready to land',
  failed: 'failed',
  interrupted: 'was interrupted',
  'usage-limit': 'is out of usage',
  'checks-failed': 'failed its checks',
  unfinished: 'stopped before it was done',
  security: 'has security issues',
  pr: 'opened a PR',
  'pr-feedback': 'has review comments',
  'pr-moved': 'PR changed',
  landed: 'landed',
  closed: 'PR closed',
  'milestone-task': 'changed since you approved it',
  request: 'asks for a task',
  connection: 'has a teammate asking for it',
  departure: 'left the team',
};

/** What a care report's session state says. */
export const SESSION_STATE: Record<string, string> = {
  stalled: 'went quiet',
  blocked: 'waits on you',
  finished: 'finished',
};

/** Rows that say the same thing again, as one row with a count: same kind,
 *  same subject (task, else session, else item). Keeps the newest. */
export function collapse<T>(rows: T[], keyOf: (r: T) => string, atOf: (r: T) => number) {
  const out = new Map<string, { row: T; count: number; all: T[] }>();
  for (const r of rows) {
    const k = keyOf(r);
    const had = out.get(k);
    if (!had) out.set(k, { row: r, count: 1, all: [r] });
    else {
      had.count++;
      had.all.push(r);
      if (atOf(r) > atOf(had.row)) had.row = r;
    }
  }
  return [...out.values()];
}

/** A core item's line (`Run r-1 on task APP-3 (project p-1) passed its checks.
 *  Answer: merge, or dismiss.`) as a person reads it: the task by key and title,
 *  the project by name, no ids, and no answer list (its buttons say that). */
export function plainTodo(
  text: string,
  names?: { key?: string | null; title?: string | null; project?: string | null } | null
): string {
  const task = taskName(names?.key, names?.title);
  return text
    .replace(/\s*Answer: [^.]*\.?\s*$/, '')
    .replace(/\b[Rr]un r-[\w-]+/g, 'The run')
    .replace(/\btask (?:[A-Z][A-Z0-9]*-\d+|t-[\w-]+)/g, task ?? 'the task')
    .replace(/\s*\(project p-[\w-]+\)/g, names?.project ? ` in ${names.project}` : '')
    .replace(/\b(?:project|session|item) [a-z]-[0-9a-f]{4,}\b\s*/g, '')
    .replace(/\b[a-z]-[0-9a-f]{6,}\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Which old report lines (written before reports carried refs) still say
 *  something: a session going quiet or ending is the Sessions page's now, and
 *  a run's report is Needs you's while it waits and nothing once it doesn't. */
export function legacyLive(text: string): boolean {
  return !/^(Session \S+ (has gone quiet|ended|says it is done)|Run r-[\w-]+ )/.test(text);
}

/** Who an address is, in words: `human:wyat` → `wyat`; an agent's
 *  (`agent:me/claude-code-214a7d`) → its program, `Claude Code`, never the id. */
export function actorName(address?: string | null): string {
  const a = (address ?? '').trim();
  if (a === '') return 'Someone';
  if (a.startsWith('human:')) return a.slice(6) || 'Someone';
  if (!a.startsWith('agent:')) return a;
  const last = a.slice(6).split('/').pop() ?? '';
  const program = last.replace(/-?[0-9a-f]{6,}$/, '');
  return program ? (clientName(program) ?? 'An agent') : 'An agent';
}
