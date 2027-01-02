// The issue page's reads and writes. The task itself, its children and its
// relations come from the store (live); history, threads, reactions, the
// branch name and the people directory are read with calls, again once a
// burst of `task.` events naming this task, or `collection.` events naming
// its project, settles.
import { useCallback, useEffect, useMemo, useState } from 'react';

import { STATUS_ORDER } from '@/components/task-glyphs';
import type { CoreMethods } from '@/core/methods.gen';
import { call, type Task, useCoreEvent, useProjects, useTasks } from '@/core/store';
import { useDebounced } from '@/lib/debounce';
import type { PropertyOption } from '@/ui/properties';

import type { Change, Thread } from './activity';
import { byOrder, issueParent, kindOf, members, milestoneOf, moveToMilestone, moveToProject, projectOf, reorder } from './place';
import { openTaskModal } from '@/shell/task-modal';

export type Reactions = Record<string, string[]>;

export interface IssueData {
  task: Task;
  /** `DIS-123`, else the id. */
  key: string;
  projectName: string;
  /** `task`, `project`, `milestone` or `initiative`. */
  kind: string;
  /** The task its `parent` names, whatever its kind (the header's crumb). */
  parent?: Task;
  /** The issue it is a sub-issue of: its parent, when that is not a container. */
  issueParent?: Task;
  /** The project and milestone it counts toward (`place.ts`). */
  project?: Task;
  milestone?: Task;
  /** Its sub-issues, in `sortOrder`. */
  children: Task[];
  /** The project's projects, milestones and initiatives: the place pickers' options. */
  containers: { projects: Task[]; milestones: Task[]; initiatives: Task[] };
  /** What a container holds: a project's milestones and issues, a milestone's issues, an initiative's projects. */
  members: { milestones: Task[]; issues: Task[]; projects: Task[] };
  /** Every live task in the project: relation targets and names. */
  siblings: Task[];
  /** Tasks this one blocks (the inverse of their `blockedBy`). */
  blocks: Task[];
  statuses: string[];
  /** `null` while reading; the error when it failed. */
  history: Change[] | null;
  threads: Thread[] | null;
  readError?: string;
  /** By target: `task:<id>`, `comment:<id>`. */
  reactions: Record<string, Reactions>;
  branch: string | null;
  me: string | null;
  people?: PropertyOption[];
}

export type Relation = 'blockedBy' | 'blocks' | 'relatedTo' | 'duplicateOf';

export interface IssueActions {
  /** Writes fields over the revisions in `base`, or the newest; rejects when someone changed them since. */
  set(fields: Record<string, unknown>, base?: Record<string, number>): Promise<void>;
  comment(body: string, replyTo?: string): Promise<void>;
  editComment(id: string, body: string): Promise<void>;
  deleteComment(id: string): Promise<void>;
  resolve(id: string, resolved: boolean): Promise<void>;
  react(target: string, emoji: string): Promise<void>;
  attach(file: string, title?: string): Promise<void>;
  detach(name: string): Promise<void>;
  link(url: string, title?: string): Promise<void>;
  unlink(url: string): Promise<void>;
  relate(kind: Relation, other: string, remove?: boolean): Promise<void>;
  createSubIssue(title: string): Promise<void>;
  /** Makes a task in this one's project: a child, a milestone, a project. */
  create(fields: Record<string, unknown>): Promise<void>;
  /** Writes another task's fields, with its revisions as `base`. */
  setOther(other: Task, fields: Record<string, unknown>): Promise<void>;
  /** Moves `task` (this one by default) to a project or milestone, its parent following when it only holds a place. */
  place(where: 'project' | 'milestone', value: string | null, task?: Task): Promise<void>;
  /** Moves `id` to index `to` of `list` (in order), writing `sortOrder`. */
  reorder(list: Task[], id: string, to: number): Promise<void>;
  archive(archived: boolean): Promise<void>;
  /** To the trash (`task.remove`): restorable for thirty days. */
  remove(task?: Task): Promise<void>;
  open(id: string): void;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
export const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** Everything the page shows for one task, kept current. */
export function useIssue(project: string | undefined, id: string | undefined): IssueData | null {
  const tasks = useTasks();
  const projects = useProjects();
  const [tick, setTick] = useState(0);
  const [reads, setReads] = useState<{
    for: string;
    history: Change[] | null;
    threads: Thread[] | null;
    reactions: Record<string, Reactions>;
    branch: string | null;
    key: string | null;
    me: string | null;
    people?: PropertyOption[];
    error?: string;
  } | null>(null);

  const task = useMemo(
    () => tasks.find((x) => x.id === id && (!project || x.project === project)) ?? null,
    [tasks, id, project]
  );
  const p = task?.project;

  // Another task's edits change nothing read here: the store has those.
  const reread = useDebounced(() => setTick((n) => n + 1), 150, 1000);
  useCoreEvent(['task.', 'collection.'], (e) => {
    if (!p || (e.params.project !== undefined && e.params.project !== p)) return;
    if (e.kind.startsWith('task.') && e.params.id !== undefined && e.params.id !== id) return;
    reread.schedule();
  });

  // The branch name and the people only change rarely; read them with the rest.
  useEffect(() => {
    if (!p || !id) return;
    let live = true;
    const want = `${p}/${id}`;
    (async () => {
      // The core has no batch `reaction.list`: the task's own goes out with the
      // first reads, then every comment's at once.
      const own = call('reaction.list', { project: p, target: `task:${id}` });
      own.catch(() => {});
      const [history, comments, branch, me, people] = await Promise.allSettled([
        call('task.history', { project: p, id }),
        call('comment.list', { project: p, task: id }),
        call('task.branch', { project: p, id }),
        call('person.me', { project: p }),
        call('person.list', { project: p }),
      ]);
      const threads = comments.status === 'fulfilled' ? comments.value.threads : null;
      const targets = [`task:${id}`, ...(threads ?? []).flatMap((t) => [t.root, ...t.replies]).map((c) => `comment:${c.id}`)];
      const reacted = await Promise.allSettled([
        own,
        ...targets.slice(1).map((target) => call('reaction.list', { project: p, target })),
      ]);
      if (!live) return;
      const reactions: Record<string, Reactions> = {};
      reacted.forEach((r, i) => {
        if (r.status === 'fulfilled') reactions[targets[i]] = r.value.reactions;
      });
      const failed = [history, comments].find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
      setReads({
        for: want,
        history: history.status === 'fulfilled' ? history.value.changes : null,
        threads,
        reactions,
        branch: branch.status === 'fulfilled' ? branch.value.branch : null,
        key: branch.status === 'fulfilled' ? branch.value.key : null,
        me:
          me.status === 'fulfilled' && me.value.person
            ? `${me.value.person.kind === 'agent' ? 'agent' : 'human'}:${me.value.person.handle}`
            : null,
        people:
          people.status === 'fulfilled' && people.value.people.length > 0
            ? people.value.people.map((x) => ({
                value: `${x.kind === 'agent' ? 'agent' : 'human'}:${x.handle}`,
                label: x.name || x.handle,
                keywords: [x.handle, ...(x.aliases ?? [])],
                group: x.kind === 'agent' ? 'Agents' : 'People',
              }))
            : undefined,
        error: failed ? String(failed.reason) : undefined,
      });
    })();
    return () => {
      live = false;
    };
  }, [p, id, tick]);

  return useMemo(() => {
    if (!task) return null;
    const siblings = tasks.filter((x) => x.project === task.project && x.fields.trashed !== true);
    const r = reads?.for === `${task.project}/${task.id}` ? reads : null;
    const parentId = str(task.fields.parent);
    const ofKind = (k: string) => siblings.filter((x) => kindOf(x) === k);
    const seen = siblings.map((x) => str(x.fields.status)).filter(Boolean);
    return {
      task,
      key: task.key || r?.key || task.id,
      projectName: projects.find((x) => x.id === task.project)?.name ?? task.project,
      kind: kindOf(task),
      parent: parentId ? siblings.find((x) => x.id === parentId) : undefined,
      issueParent: issueParent(siblings, task),
      project: projectOf(siblings, task),
      milestone: milestoneOf(siblings, task),
      children: kindOf(task) === 'task' ? byOrder(siblings.filter((x) => str(x.fields.parent) === task.id)) : [],
      containers: { projects: ofKind('project'), milestones: ofKind('milestone'), initiatives: ofKind('initiative') },
      members: members(siblings, task),
      siblings,
      blocks: siblings.filter((x) => list(x.fields.blockedBy).includes(task.id)),
      statuses: [...new Set([...STATUS_ORDER, ...seen])],
      history: r?.history ?? null,
      threads: r?.threads ?? null,
      readError: r?.error,
      reactions: r?.reactions ?? {},
      branch: r?.branch ?? null,
      me: r?.me ?? null,
      people: r?.people,
    };
  }, [task, tasks, projects, reads]);
}

const TOP = new Set(['status', 'title', 'priority', 'assignee']);
const CREATE_TOP = new Set(['title', 'body', 'status', 'kind', 'priority', 'parent', 'labels', 'assignee']);

/** `task.set` on `t` over each field's revision in `from`, or its newest; throws when someone changed one since. */
async function write(t: Task, fields: Record<string, unknown>, from: Record<string, number> = {}) {
  if (Object.keys(fields).length === 0) return;
  const top: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  const base: Record<string, number> = {};
  for (const [k, v] of Object.entries(fields)) {
    // The core's "nobody" is the literal `none`; a null assignee would be no change.
    (TOP.has(k) ? top : rest)[k] = k === 'assignee' && v === null ? 'none' : v;
    base[k] = from[k] ?? t.revs[k] ?? 0;
  }
  const out = await call('task.set', {
    project: t.project,
    id: t.id,
    ...top,
    ...(Object.keys(rest).length ? { fields: rest } : {}),
    base,
  });
  const stale = Object.entries(out.stale ?? {});
  if (stale.length) {
    const [k, s] = stale[0];
    throw new Error(`${s.actor.replace(/^(human|agent):/, '')} changed ${k} meanwhile; yours was not saved`);
  }
}

/** The writes, bound to one task. */
export function useIssueActions(data: IssueData | null): IssueActions {
  const t = data?.task;
  const project = t?.project ?? '';
  const id = t?.id ?? '';
  const set = useCallback(
    async (fields: Record<string, unknown>, base?: Record<string, number>) => (t ? write(t, fields, base) : undefined),
    [t]
  );
  const siblings = data?.siblings;
  return useMemo<IssueActions>(
    () => ({
      set,
      comment: async (body, replyTo) => void (await call('comment.add', { project, task: id, body, replyTo })),
      editComment: async (cid, body) => void (await call('comment.edit', { project, id: cid, body })),
      deleteComment: async (cid) => void (await call('comment.delete', { project, id: cid })),
      resolve: async (cid, resolved) => void (await call('comment.resolve', { project, id: cid, resolved })),
      react: async (target, emoji) => void (await call('reaction.toggle', { project, target, emoji })),
      attach: async (file, title) => void (await call('task.attach', { project, id, file, title })),
      detach: async (name) => void (await call('task.detach', { project, id, name })),
      link: async (url, title) => void (await call('task.link', { project, id, url, title })),
      unlink: async (url) => void (await call('task.link', { project, id, url, remove: true })),
      relate: async (kind, other, remove) => {
        if (!t) return;
        if (kind === 'blocks') {
          // Stored on the other task, as its `blockedBy`.
          const o = siblings?.find((x) => x.id === other);
          if (!o) throw new Error(`No task ${other}`);
          const now = list(o.fields.blockedBy);
          const next = remove ? now.filter((x) => x !== t.id) : [...new Set([...now, t.id])];
          await write(o, { blockedBy: next });
          return;
        }
        if (kind === 'duplicateOf') {
          await set({ duplicateOf: remove ? null : other });
          return;
        }
        const now = list(t.fields[kind]);
        await set({ [kind]: remove ? now.filter((x) => x !== other) : [...new Set([...now, other])] });
      },
      createSubIssue: async (title) =>
        void (await call('task.create', {
          project,
          title,
          parent: id,
          ...(typeof t?.fields.milestone === 'string' ? { fields: { milestone: t.fields.milestone } } : {}),
        })),
      create: async (fields) => {
        const top: Record<string, unknown> = {};
        const rest: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(fields)) (CREATE_TOP.has(k) ? top : rest)[k] = v;
        await call('task.create', {
          project,
          title: String(top.title ?? ''),
          ...top,
          ...(Object.keys(rest).length ? { fields: rest } : {}),
        } as CoreMethods['task.create']['params']);
      },
      setOther: (other, fields) => write(other, fields),
      place: async (where, value, task) => {
        const it = task ?? t;
        if (!it || !siblings) return;
        const fields = where === 'project' ? moveToProject(siblings, it, value) : moveToMilestone(siblings, it, value);
        if (!fields) throw new Error("a sub-issue is in its parent task's project");
        await write(it, fields);
      },
      reorder: async (items, which, to) => {
        for (const w of reorder(items, which, to)) {
          const it = items.find((x) => x.id === w.id);
          if (it) await write(it, { sortOrder: w.sortOrder });
        }
      },
      archive: async (archived) => set({ archivedAt: archived ? new Date().toISOString() : null }),
      remove: async (task) => void (await call('task.remove', { project, id: (task ?? t)?.id ?? id })),
      open: (other) => openTaskModal(project, other),
    }),
    [set, project, id, t, siblings]
  );
}
