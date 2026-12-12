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

// The order groups are shown in, and which states each holds. Teammates' live
// sessions have their own group: they wait on their person, not you.
export const GROUPS = [
  {
    key: 'needs',
    title: 'Needs you',
    states: ['blocked', 'error', 'stalled'],
    tint: 'var(--state-waiting-fg)',
  },
  { key: 'working', title: 'Working', states: ['working'], tint: 'var(--state-landing-fg)' },
  { key: 'waiting', title: 'Waiting', states: ['idle', 'done', null], tint: 'var(--text-ghost)' },
  { key: 'teammates', title: 'Teammates', states: [], tint: 'var(--text-ghost)' },
  { key: 'ended', title: 'Ended', states: ['ended'], tint: 'var(--text-ghost)' },
] as const;
const TEAMMATES = GROUPS.findIndex((g) => g.key === 'teammates');

/** The app marks a teammate's session `remote`; what it carries never decides. */
export const theirs = (s: Session) => s.remote === true;

export function groupOf(s: Session) {
  if (theirs(s) && s.state !== 'ended') return TEAMMATES;
  const i = GROUPS.findIndex((g) => (g.states as readonly (string | null)[]).includes(s.state ?? null));
  return i === -1 ? 2 : i;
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
    const inside = cwd === p.path || cwd.startsWith(`${p.path.replace(/\/+$/, '')}/`);
    if (inside && (!best || p.path.length > (best.path?.length ?? 0))) best = p;
  }
  return best;
}

export function rowsOf(
  sessions: Session[],
  terminals: Terminal[],
  tasks: Task[],
  runs: Run[],
  projects: Pick<Project, 'id' | 'name' | 'path'>[] = []
): RowModel[] {
  const projectName = new Map(projects.map((p) => [p.id, p.name ?? p.id]));
  const names = new Map(terminals.map((t) => [t.id, t.name || t.argv.join(' ')]));
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const runBySession = new Map<string, Run>();
  for (const r of runs) {
    if (r.session) runBySession.set(r.session, r);
  }
  return [...sessions]
    .sort((a, b) => groupOf(a) - groupOf(b) || (b.startedAtMs ?? 0) - (a.startedAtMs ?? 0))
    .map((s): RowModel => {
      const other = theirs(s);
      const task = other && s.task ? (taskById.get(s.task) ?? null) : null;
      // An agent run's session goes by its task's title, not the run's id.
      const run = other ? undefined : runBySession.get(s.id);
      const runTask = run ? (taskById.get(run.task) ?? null) : null;
      // Never the id: a session goes by its task, else its program, folder
      // and words, else its terminal's name.
      const shell = s.terminal ? names.get(s.terminal) : null;
      const bare = !s.client && !s.label && !s.purpose && !s.status?.message;
      const plain = (bare && shell) || sessionName(s);
      const title = other && !s.label && task ? nameOfTask(task) : runTask ? nameOfTask(runTask) : plain;
      const said = runTask && s.status?.message ? s.status.message : null;
      const project = run
        ? (projectName.get(run.project) ?? null)
        : (projectOf(s.cwd, projects)?.name ?? null);
      return { s, title, said, task, run: run ?? null, project };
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
