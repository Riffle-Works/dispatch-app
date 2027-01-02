// The Threads list's logic: which threads wait on you, and the groups they sit
// in. Pure, for `node --test`.
import type { Project, Run, Task } from '@/core/store';
import type { InboxItem, Message } from '@/components/mail';

import { RUN_OVER } from '../../lib/completion.ts';
import { projectOf } from '../sessions/model.ts';

export type Thread = {
  id: string;
  latest: Message;
  unread: number;
  via: string;
  waiting: boolean;
  /** The project it is about, when that is known. */
  project: string | null;
  lost?: boolean;
};
export type Group = { key: string; name: string; project: string | null; threads: Thread[] };

type Asker = { id: string; address: string; state?: string | null; cwd?: string | null };
/** What tells whether an asker is still there, and which project it works in. */
export type Known = {
  sessions: readonly Asker[];
  runs: readonly Pick<Run, 'session' | 'project' | 'state'>[];
  tasks: readonly Pick<Task, 'id' | 'key' | 'project'>[];
  projects: readonly Pick<Project, 'id' | 'name' | 'path'>[];
};

const TASK = /\bt-[0-9a-f]{8}\b|\b[A-Z][A-Z0-9]*-\d+\b/g;

function lookup({ sessions, runs, tasks, projects }: Known) {
  const session = new Map(sessions.map((s) => [s.address, s]));
  const run = new Map(runs.flatMap((r) => (r.session ? [[r.session, r] as const] : [])));
  const known = new Set(projects.map((p) => p.id));
  const task = new Map<string, string>();
  for (const t of tasks) {
    task.set(t.id, t.project);
    if (t.key) task.set(t.key, t.project);
  }
  // `agent:me/t12`: the session is what follows the slash.
  const runOf = (m: Message) => run.get(m.from.slice(m.from.lastIndexOf('/') + 1));
  return {
    /** Whether someone is left to hear an answer: a person, or an agent still at work. */
    hears(m: Message): boolean {
      if (m.who || !m.from.startsWith('agent:')) return true;
      const s = session.get(m.from);
      if (s && s.state !== 'ended') return true;
      const r = runOf(m);
      return !!r && !RUN_OVER.has(r.state);
    },
    /** The project `m` names, its writer works in, or whose task it names. */
    project(m: Message): string | null {
      const said = (m.data as { project?: unknown } | null | undefined)?.project;
      const id = typeof said === 'string' ? said : (said as { id?: unknown } | null | undefined)?.id;
      if (typeof id === 'string' && known.has(id)) return id;
      const at = runOf(m)?.project ?? projectOf(session.get(m.from)?.cwd, [...projects])?.id;
      if (at && known.has(at)) return at;
      for (const name of m.body.match(TASK) ?? []) {
        const of = task.get(name);
        if (of && known.has(of)) return of;
      }
      return null;
    },
  };
}

/** Threads from the inbox, newest first, then the ones you sent that never arrived. */
export function threadsOf(items: readonly InboxItem[], lost: readonly InboxItem[], known: Known): Thread[] {
  const { hears, project } = lookup(known);
  const by = new Map<string, Thread>();
  for (const { delivery, message } of items) {
    const th = by.get(message.thread) ?? {
      id: message.thread,
      latest: message,
      unread: 0,
      via: delivery.via,
      waiting: false,
      project: null,
    };
    if (message.createdAtMs >= th.latest.createdAtMs) th.latest = message;
    if (delivery.state === 'notified' || delivery.state === 'held') th.unread++;
    const asks = message.kind === 'question' || message.kind === 'handoff';
    if (asks && delivery.state !== 'answered' && hears(message)) th.waiting = true;
    th.project ??= project(message);
    by.set(message.thread, th);
  }
  const all = [...by.values()].sort((x, y) => y.latest.createdAtMs - x.latest.createdAtMs);
  for (const { message } of lost)
    if (!by.has(message.thread))
      all.push({ id: message.thread, latest: message, unread: 0, via: 'direct', waiting: false, project: null, lost: true });
  return all;
}

// The words every ask of a kind opens with: said by the group, or the thread itself.
const OPENINGS = [
  /^Task request rq-\w+ for project \S+?(?:, for the Overseer)?: /,
  /^The (?:agent|Overseer) (?:asks|wants) to (?:use )?/,
];

/** A message as a list shows it: what it is about first. */
export function headline(body: string): string {
  const open = OPENINGS.map((o) => o.exec(body)?.[0]).find(Boolean);
  const rest = open ? body.slice(open.length).trim() : '';
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : body;
}

/** What never arrived, what waits on you, then each project by its newest thread, then the rest. */
export function groupsOf(threads: readonly Thread[], projects: Known['projects']): Group[] {
  const names = new Map(projects.map((p) => [p.id, p.name ?? p.id]));
  const groups = new Map<string, Group>();
  const add = (key: string, name: string, th: Thread, project: string | null = null) => {
    const g = groups.get(key) ?? { key, name, project, threads: [] };
    g.threads.push(th);
    groups.set(key, g);
  };
  for (const th of threads) {
    if (th.lost) add('Not delivered', 'Not delivered', th);
    else if (th.waiting) add('Needs you', 'Needs you', th);
    else if (th.project) add(`p:${th.project}`, names.get(th.project) ?? th.project, th, th.project);
    else if (th.via === 'channel') add('Channels', 'Channels', th);
    else add('Direct', 'Direct', th);
  }
  const rank = (g: Group) => (g.project ? 2 : ['Not delivered', 'Needs you', '', 'Channels', 'Direct'].indexOf(g.key));
  return [...groups.values()].sort((a, b) => rank(a) - rank(b));
}
