// The sessions list's logic, moved as is from defaults/mods/sessions: the
// groups and their order, whose a session is, its name and what it waits on.
import type { CoreMethods } from '@/core/methods.gen';
import type { Run, Task } from '@/core/store';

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
};

/** Everything a row shows, worked out once per list change. */
export function rowsOf(sessions: Session[], terminals: Terminal[], tasks: Task[], runs: Run[]): RowModel[] {
  const names = new Map(terminals.map((t) => [t.id, t.name || t.argv.join(' ')]));
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const runBySession = new Map<string, Run>();
  for (const r of runs) {
    if (r.session) runBySession.set(r.session, r);
  }
  return [...sessions]
    .sort((a, b) => groupOf(a) - groupOf(b) || (b.startedAtMs ?? 0) - (a.startedAtMs ?? 0))
    .map((s) => {
      const other = theirs(s);
      const task = other && s.task ? (taskById.get(s.task) ?? null) : null;
      // An agent run's session goes by its task's title, not the run's id.
      const run = other ? undefined : runBySession.get(s.id);
      const runTask = run ? (taskById.get(run.task) ?? null) : null;
      const plain =
        s.label || s.status?.message || (s.terminal ? names.get(s.terminal) : null) || s.client || s.id;
      const title =
        other && !s.label && task
          ? String(task.fields.title ?? task.id)
          : runTask
            ? String(runTask.fields.title ?? runTask.id)
            : plain;
      const said = runTask && s.status?.message ? s.status.message : null;
      return { s, title, said, task };
    });
}

export const ago = (ms: number | null | undefined) => {
  if (!ms) return '';
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};
