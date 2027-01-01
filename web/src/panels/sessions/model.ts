// The sessions list's logic, moved as is from defaults/mods/sessions: the
// groups and their order, whose a session is, its name and what it waits on.
import type { CoreMethods } from '@/core/methods.gen';
import type { Project, Run, Task } from '@/core/store';
import { nameOfTask, sessionName } from '../../lib/names.ts';

export type Session = CoreMethods['session.list']['result']['sessions'][number] & {
  /** Set by the app's mirror on a teammate's session (`model::teammates`). */
  remote?: boolean;
  /** Whose it is, from the team's signed device list. */
  who?: string | null;
};
export type Terminal = CoreMethods['terminal.list']['result']['terminals'][number];

// The order groups are shown in. Needs you holds only sessions with a question
// or approval pending on you; quiet ones (stalled, errored) wait on no one, so
// they sit in their own group, collapsed. Imported holds Claude Code sessions
// brought in and not running (`useImports`), which are no core's sessions yet. Teammates' live sessions have their
// own group: they wait on their person, not you.
export const GROUPS = [
  { key: 'needs', title: 'Needs you' },
  { key: 'working', title: 'Working' },
  { key: 'waiting', title: 'Waiting' },
  { key: 'imported', title: 'Imported' },
  { key: 'quiet', title: 'Quiet' },
  { key: 'teammates', title: 'Teammates' },
  { key: 'ended', title: 'Ended' },
] as const;
const G = Object.fromEntries(GROUPS.map((g, i) => [g.key, i])) as Record<(typeof GROUPS)[number]['key'], number>;

/** The app marks a teammate's session `remote`; what it carries never decides. */
export const theirs = (s: Session) => s.remote === true;

/** Sessions an open question or approval waits on (the Overseer's items' `session`). */
export type Asks = ReadonlySet<string>;
const noAsks: Asks = new Set();

/** Whether a question or approval of this session waits on you: an open item
 *  names it, or it is blocked on a permission, a question or your mail. */
export function asksYou(s: Pick<Session, 'id' | 'state' | 'status' | 'waitingOn' | 'remote'>, asks: Asks = noAsks) {
  if (s.remote === true || s.state === 'ended') return false;
  if (asks.has(s.id)) return true;
  if (s.state !== 'blocked') return false;
  const kind = s.status?.kind;
  return kind === 'permission' || kind === 'question' || /^m-/.test(s.waitingOn ?? '');
}

export function groupOf(s: Session, asks: Asks = noAsks) {
  if (theirs(s) && s.state !== 'ended') return G.teammates;
  if (asksYou(s, asks)) return G.needs;
  switch (s.state) {
    case 'working':
      return G.working;
    case 'stalled':
    case 'error':
      return G.quiet;
    case 'ended':
      return G.ended;
    default:
      return G.waiting;
  }
}

/** Who or what a blocked session waits on. */
export function waitingOn(s: Session): string | null {
  if (s.state !== 'blocked') return null;
  if (theirs(s)) return s.who ?? 'them';
  if (/^m-/.test(s.waitingOn ?? '')) return s.status?.kind === 'question' ? 'your answer' : 'your approval';
  return s.waitingOn || s.status?.kind || 'you';
}

export type RowModel = {
  s: Session;
  title: string;
  /** The agent's own word on what it is doing, under its task's title. */
  said: string | null;
  /** The task a teammate's session works on: clicking opens it. */
  task: Task | null;
  /** The run this session is the agent of (own sessions only). */
  run: Run | null;
  /** The project it works in, by name: its run's, else the one its folder is in. */
  project: string | null;
  projectId: string | null;
};

/** Where clicking a row goes: `show(view, args)`. */
export type Target = { view: string; args: Record<string, unknown> };

/**
 * Where a row opens. Every own session opens something: its run's page, its
 * terminal, or else its session page (a Claude Code or Codex session attached
 * over MCP has no terminal the core holds). A teammate's opens its task, or
 * nothing when the task isn't here.
 */
export function openTarget(m: Pick<RowModel, 's' | 'task' | 'run'>): Target | null {
  const { s, task, run } = m;
  if (theirs(s)) return task ? { view: 'task', args: { project: task.project, id: task.id } } : null;
  if (run) return { view: 'run', args: s.terminal ? { run: run.id, terminal: s.terminal } : { run: run.id } };
  if (s.terminal) return { view: 'terminal', args: { terminal: s.terminal } };
  return { view: 'session', args: { session: s.id } };
}

/** Everything a row shows, worked out once per list change. */
/** The project a folder is in: the deepest whose path holds it. */
export function projectOf(cwd: string | null | undefined, projects: Pick<Project, 'id' | 'name' | 'path'>[]) {
  if (!cwd) return null;
  let best: (typeof projects)[number] | null = null;
  for (const p of projects) {
    if (!p.path) continue;
    const inside = cwd === p.path || /^[\\/]/.test(cwd.startsWith(p.path.replace(/[\\/]+$/, '')) ? cwd.slice(p.path.replace(/[\\/]+$/, '').length) : '');
    if (inside && (!best || p.path.length > (best.path?.length ?? 0))) best = p;
  }
  return best;
}

export function rowsOf(
  sessions: Session[],
  terminals: Terminal[],
  tasks: Task[],
  runs: Run[],
  projects: Pick<Project, 'id' | 'name' | 'path'>[] = [],
  asks: Asks = noAsks,
  /** Imported sessions' titles, by the live session each is open as. */
  titles: ReadonlyMap<string, string> = new Map()
): RowModel[] {
  const projectName = new Map(projects.map((p) => [p.id, p.name ?? null]));
  const names = new Map(terminals.map((t) => [t.id, t.name || t.argv.join(' ')]));
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const runBySession = new Map<string, Run>();
  const runById = new Map<string, Run>();
  for (const r of runs) {
    runById.set(r.id, r);
    if (r.session) runBySession.set(r.session, r);
  }
  return [...sessions]
    .sort((a, b) => groupOf(a, asks) - groupOf(b, asks) || (b.startedAtMs ?? 0) - (a.startedAtMs ?? 0))
    .map((s): RowModel => {
      const other = theirs(s);
      const task = other && s.task ? (taskById.get(s.task) ?? null) : null;
      const run = other ? undefined : (runBySession.get(s.id) ?? (s.run ? runById.get(s.run) : undefined));
      // The task it holds: its run's, else the one the core says it works on.
      const held = run ? taskById.get(run.task) : s.task ? taskById.get(s.task) : undefined;
      const projectId = run?.project ?? projectOf(s.cwd, projects)?.id ?? null;
      const project = projectId ? (projectName.get(projectId) ?? null) : null;
      // Never an id: a session goes by its task, its words, its project,
      // its terminal's name, then its folder. The Overseer's own turns run in
      // terminals named after its conversation.
      const shell = s.terminal ? names.get(s.terminal) : null;
      const bare = !s.label && !s.purpose && !s.status?.message;
      const title = held
        ? nameOfTask(held)
        : /^o-\w+-turn\d+$/.test(shell ?? '')
          ? 'Overseer'
          : bare && !other && titles.has(s.id)
          ? titles.get(s.id)!
          : bare && shell && !shell.startsWith(`${s.id}.`)
          ? shell
          : sessionName(s, { project });
      const said = held && s.status?.message ? s.status.message : null;
      return { s, title, said, task, run: run ?? null, project, projectId };
    });
}

export const ago = (ms: number | null | undefined) => {
  if (!ms) return '';
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};

/** A session's own shells are terminals named `<session>.shell.<n>`. */
export const isShellOf = (session: string, t: Pick<Terminal, 'name'>) =>
  (t.name ?? '').startsWith(`${session}.shell.`);

/** The name for a session's next shell: the first `<session>.shell.<n>` no live one has. */
export function nextShellName(session: string, terminals: Pick<Terminal, 'name' | 'state'>[]): string {
  const taken = new Set(terminals.filter((t) => t.state !== 'ended').map((t) => t.name));
  let n = 1;
  while (taken.has(`${session}.shell.${n}`)) n++;
  return `${session}.shell.${n}`;
}
