// Dev only, never in the app's bundle: the issue page from fixtures, for
// screenshots and for trying it by hand. `pnpm dev`, then open
// http://localhost:5179/src/views/issue/gallery/index.html?theme=dark
// Writes change the fixture in memory, so comments, reactions, edits and
// relations all respond.
import { useMemo, useState } from 'react';

import type { Task } from '@/core/store';
import { PanelHeader } from '@/shell/layout';
import { TooltipProvider } from '@/ui/tooltip';

import type { Change, Comment, Thread } from '../activity';
import type { IssueActions, IssueData, Reactions } from '../data';
import { IssueCopyActions, IssueView } from '../IssueView';

const NOW = Date.now();
const H = 3_600_000;
const P = 'p-66ccba';

const task = (id: string, key: string, fields: Record<string, unknown>): Task => ({
  project: P,
  id,
  key,
  fields: { status: 'backlog', priority: 'none', ...fields },
  revs: {},
  records: [],
  pending: false,
});

const ME = 'human:wyat';
const ISSUE = task('t-142', 'DIS-142', {
  title: 'Issue page: merge field history with comment threads',
  body: [
    'Linear shows one timeline per issue: **who changed what**, interleaved with comment threads.',
    '',
    '- Read `task.history` and `comment.list`, merge oldest first',
    '- Fold a burst of edits to one field into one line',
    '- Threads resolve at the root; replies stay attached',
    '',
    'See `docs/plans/2026-12-06-linear-parity.md`, lane **U3**.',
  ].join('\n'),
  status: 'started',
  priority: 'high',
  assignee: ME,
  labels: ['linear-parity', 'design'],
  estimate: 5,
  dueDate: new Date(NOW + 3 * 24 * H).toISOString().slice(0, 10),
  milestone: 'e-1ffc7a99',
  creator: 'human:wyat',
  created: new Date(NOW - 50 * H).toISOString(),
  updated: new Date(NOW - 0.2 * H).toISOString(),
  relatedTo: ['t-141'],
  blockedBy: ['t-120'],
  links: [{ url: 'https://linear.app/docs/issue-relations', title: 'Linear docs: issue relations' }],
  attachments: [{ name: '9f2c1e.png', mime: 'image/png', bytes: 182_330, title: 'activity-mock.png' }],
});
const OTHERS: Task[] = [
  task('e-1ffc7a99', 'DIS-100', { title: 'Linear parity: app', kind: 'milestone' }),
  task('t-120', 'DIS-120', { title: 'Core: task.history folds the log', status: 'done', assignee: 'agent:claude' }),
  task('t-141', 'DIS-141', { title: 'Issue list and board (U1)', status: 'started', assignee: 'human:ada' }),
  task('t-150', 'DIS-150', { title: 'Keyboard layer opens pickers (U5)', blockedBy: ['t-142'] }),
  task('t-143', 'DIS-143', { title: 'Activity: fold edits within five minutes', status: 'done', parent: 't-142', priority: 'medium', assignee: ME }),
  task('t-144', 'DIS-144', { title: 'Thread card with replies and resolve', status: 'done', parent: 't-142', priority: 'medium', assignee: 'agent:claude' }),
  task('t-145', 'DIS-145', { title: '@mention suggestions in the composer', status: 'started', parent: 't-142', priority: 'low', assignee: ME }),
  task('t-146', 'DIS-146', { title: 'Drop files on the page to attach', status: 'todo', parent: 't-142' }),
];

const ch = (seq: number, hoursAgo: number, actor: string, what: string, field?: string, old?: unknown, now?: unknown): Change => ({
  seq,
  atMs: NOW - hoursAgo * H,
  actor,
  task: 't-142',
  what,
  field,
  old,
  new: now,
});
const HISTORY: Change[] = [
  ch(1, 50, ME, 'created'),
  ch(2, 49, ME, 'set', 'labels', [], ['linear-parity']),
  ch(3, 30, 'agent:overseer', 'set', 'assignee', null, ME),
  ch(4, 26, ME, 'set', 'status', 'todo', 'started'),
  ch(5, 20, ME, 'set', 'blockedBy', [], ['t-120']),
  ch(6, 6, 'human:ada', 'set', 'priority', 'medium', 'high'),
  ch(7, 2, ME, 'set', 'labels', ['linear-parity'], ['linear-parity', 'design']),
  {
    seq: 8,
    atMs: NOW - 1.5 * H,
    actor: 'agent:claude',
    task: 't-142',
    what: 'record',
    record: { seq: 1, kind: 'finding', entry: { text: 'Comments live in their own collection, so history never repeats them.' }, actor: 'agent:claude', atMs: NOW - 1.5 * H },
  },
];
const c = (id: string, hoursAgo: number, author: string, body: string, extra: Partial<Comment> = {}): Comment => ({
  id,
  task: 't-142',
  body,
  author,
  createdMs: NOW - hoursAgo * H,
  updatedMs: NOW - hoursAgo * H,
  ...extra,
});
const THREADS: Thread[] = [
  {
    root: c('c1', 40, 'human:ada', 'Should resolved threads stay in place or move to the end? @wyat'),
    replies: [
      c('c2', 39, ME, 'In place, collapsed to one line — same as Linear.', { replyTo: 'c1' }),
      c('c3', 38, 'human:ada', 'Works for me.', { replyTo: 'c1' }),
    ],
  },
  { root: c('c4', 12, 'human:grace', 'First pass of the rail: the U0 pickers fit in the `row` variant.', { resolved: true }), replies: [] },
  { root: c('c5', 1, 'agent:claude', 'Branch pushed. Screenshots in the PR, light and dark.', { edited: true }), replies: [] },
];
const PEOPLE = [
  { value: ME, label: 'Wyat', group: 'People' },
  { value: 'human:ada', label: 'Ada', group: 'People' },
  { value: 'human:grace', label: 'Grace', group: 'People' },
  { value: 'agent:claude', label: 'claude', group: 'Agents' },
];

export function Gallery() {
  const [issue, setIssue] = useState(ISSUE);
  const [threads, setThreads] = useState(THREADS);
  const [reactions, setReactions] = useState<Record<string, Reactions>>({
    'task:t-142': { '👍': ['human:ada', 'human:grace'], '🚀': [ME] },
    'comment:c2': { '👍': ['human:ada'] },
    'comment:c5': { '🎉': [ME, 'human:ada'] },
  });
  const siblings = useMemo(() => [issue, ...OTHERS], [issue]);
  const data: IssueData = {
    task: issue,
    key: 'DIS-142',
    projectName: 'dispatch-app',
    kind: 'task',
    containers: { projects: [], milestones: [], initiatives: [] },
    members: { milestones: [], issues: [], projects: [] },
    children: OTHERS.filter((t) => t.fields.parent === 't-142'),
    siblings,
    blocks: OTHERS.filter((t) => (t.fields.blockedBy as string[] | undefined)?.includes('t-142')),
    statuses: ['backlog', 'todo', 'started', 'review', 'done', 'canceled'],
    history: HISTORY,
    threads,
    reactions,
    branch: 'wyat/dis-142-issue-page-merge-field-history',
    me: ME,
    people: PEOPLE,
  };
  const ok = async () => {};
  const setFields = async (f: Record<string, unknown>) => setIssue((t) => ({ ...t, fields: { ...t.fields, ...f } }));
  const actions: IssueActions = {
    set: setFields,
    comment: async (body, replyTo) => {
      const n = c(`c${Date.now()}`, 0, ME, body, { replyTo });
      setThreads((ts) => (replyTo ? ts.map((t) => (t.root.id === replyTo ? { ...t, replies: [...t.replies, n] } : t)) : [...ts, { root: n, replies: [] }]));
    },
    editComment: async (id, body) =>
      setThreads((ts) => ts.map((t) => ({ root: t.root.id === id ? { ...t.root, body, edited: true } : t.root, replies: t.replies.map((r) => (r.id === id ? { ...r, body, edited: true } : r)) }))),
    deleteComment: async (id) =>
      setThreads((ts) => ts.map((t) => ({ root: t.root.id === id ? { ...t.root, body: '', deleted: true } : t.root, replies: t.replies.map((r) => (r.id === id ? { ...r, body: '', deleted: true } : r)) }))),
    resolve: async (id, resolved) => setThreads((ts) => ts.map((t) => (t.root.id === id ? { ...t, root: { ...t.root, resolved } } : t))),
    react: async (target, emoji) =>
      setReactions((r) => {
        const now = r[target]?.[emoji] ?? [];
        return { ...r, [target]: { ...r[target], [emoji]: now.includes(ME) ? now.filter((x) => x !== ME) : [...now, ME] } };
      }),
    attach: ok,
    detach: ok,
    create: ok,
    setOther: ok,
    place: ok,
    reorder: ok,
    archive: async (archived) => setFields({ archivedAt: archived ? new Date().toISOString() : null }),
    remove: ok,
    link: async (url, title) => setFields({ links: [...((issue.fields.links as unknown[]) ?? []), { url, title: title ?? '' }] }),
    unlink: async (url) => setFields({ links: ((issue.fields.links as { url: string }[]) ?? []).filter((l) => l.url !== url) }),
    relate: async (kind, other, remove) => {
      if (kind === 'blocks' || kind === 'duplicateOf') return setFields(kind === 'duplicateOf' ? { duplicateOf: remove ? null : other } : {});
      const now = (issue.fields[kind] as string[] | undefined) ?? [];
      return setFields({ [kind]: remove ? now.filter((x) => x !== other) : [...now, other] });
    },
    createSubIssue: ok,
    open: () => {},
  };
  return (
    <TooltipProvider>
      <div className="bg-background text-foreground flex h-full flex-col">
        <PanelHeader>
          <nav className="text-muted-foreground flex min-w-0 items-center gap-1 pl-1">
            <span className="font-medium">dispatch-app</span>
            <span aria-hidden>›</span>
            <span className="text-foreground font-book tabular-nums">DIS-142</span>
          </nav>
          <div className="flex-1" />
          <IssueCopyActions data={data} />
        </PanelHeader>
        <IssueView data={data} actions={actions} />
      </div>
    </TooltipProvider>
  );
}
