// Dev only: what `columns.mjs` shows. Every list mixes short and long titles, short, long and
// missing project names, and rows with no action, one, or another one.
const now = Date.now();
const MIN = 60_000;
const ago = (m) => now - m * MIN;
const iso = (d) => new Date(now + d * 86_400_000).toISOString().slice(0, 10);

const LONG = 'Read a whole audiobook aloud without losing the place when the phone locks or a call comes in halfway';
const titles = ['Fix login', LONG, 'Sync chapters', `${LONG}, then again on the next device`, 'Gift cards', 'Retry a failed upload twice', 'Trim silence'];
const title = (i) => titles[i % titles.length];

const projects = [
  { id: 'p1', name: 'audio-book', path: '/Users/me/audio-book' },
  { id: 'p2', name: 'web', path: '/Users/me/web' },
  { id: 'p3', name: 'a-very-long-project-name-indeed', path: '/Users/me/long' },
];
const PROJECTS = ['p1', 'p1', 'p2', 'p3', 'p1', 'p2', 'p3'];
const STATUS = ['ready', 'working', 'backlog', 'review', 'ready', 'working', 'done'];
const PRIORITY = ['high', 'none', 'urgent', 'low', 'medium', 'none', 'high'];

const task = (i, project, fields = {}) => ({
  project,
  id: `t-${project}-${i}`,
  key: i % 7 === 5 ? null : `${project === 'p2' ? 'W' : 'AUDIO'}-${[4, 39, 128, 7, 1204, 0, 15][i % 7]}`,
  fields: {
    title: title(i),
    kind: 'task',
    status: STATUS[i % 7],
    priority: PRIORITY[i % 7],
    assignee: i % 3 === 0 ? 'human:me' : 'none',
    labels: [['bug'], [], ['ui', 'a11y'], ['a-very-long-label-name', 'bug', 'ui'], [], ['ui'], []][i % 7],
    estimate: [1, null, 13, null, 2, 3, null][i % 7],
    dueDate: [null, iso(1), null, iso(40), null, iso(-3), null][i % 7],
    milestone: i % 2 ? `m-${project}` : null,
    parent: `c-${project}`,
    created: new Date(ago(9000 * (i + 1))).toISOString(),
    updated: new Date(ago(70 * (i + 1))).toISOString(),
    ...fields,
  },
  revs: {},
  records: [],
  pending: false,
  subIssues: i % 3 === 1 ? { total: 4, done: 1 } : undefined,
});
const tasks = [];
for (const p of projects) for (let i = 0; i < 14; i++) tasks.push(task(i, p.id));
for (const p of projects) {
  tasks.push({ project: p.id, id: `c-${p.id}`, key: null, fields: { title: `${p.name} launch`, kind: 'project', status: 'working', priority: 'none' }, revs: {}, records: [], pending: false });
  tasks.push({ project: p.id, id: `m-${p.id}`, key: null, fields: { title: 'Beta', kind: 'milestone', status: 'ready', parent: `c-${p.id}` }, revs: {}, records: [], pending: false });
}

const spent = { costUsd: 1, turns: 9, tokens: 1000 };
const RUN = ['working', 'fixing', 'checking', 'reviewing', 'ready', 'pr-open', 'failed', 'checks-failed', 'starting', 'ready'];
const runs = RUN.map((state, i) => ({
  id: `r${i}`,
  project: PROJECTS[i % 7],
  task: `t-${PROJECTS[i % 7]}-${i}`,
  agent: 'claude',
  adapter: 'claude',
  mode: 'auto',
  worktree: { path: '/tmp/w', branch: 'b', base: 'main', baseSha: 'x' },
  state,
  round: 0,
  session: `s${i}`,
  costUsd: 1,
  turns: [3, 42, 118][i % 3],
  tokens: 1000,
  caps: {},
  writes: [],
  approvedTools: [],
  usage: { work: spent, reviews: spent, review: spent },
  createdAtMs: ago(60 * (i + 1)),
  updatedAtMs: ago([1, 50, 3000, 200000][i % 4]),
}));
// One task with every kind of run row: turns of each length, and one that can try again.
for (const [i, turns] of [3, 42, 118, 9].entries())
  runs.push({ ...runs[6], id: `own${i}`, project: 'p1', task: 't-p1-0', session: null, turns, failure: i === 3 ? { kind: 'usage-limit', resetsAtMs: now + 9e6 } : undefined, updatedAtMs: ago([1, 50, 3000, 200000][i]) });

const KINDS = [
  ['review', ['land', 'dismiss']],
  ['review', ['land', 'dismiss']],
  ['failed', ['retry', 'dismiss']],
  ['security', ['send-back', 'dismiss']],
  ['closed', ['dismiss']],
  ['pr', []],
  ['review', ['land']],
  ['checks-failed', ['retry', 'dismiss']],
];
const items = KINDS.map(([kind, choices], i) => ({
  item: `i${i}`,
  kind,
  project: PROJECTS[i % 7],
  task: `t-${PROJECTS[i % 7]}-${i}`,
  run: i === 7 ? 'r0' : undefined,
  todo: '',
  choices,
  method: '',
  level: 'notify',
  via: [],
  atMs: ago([4000, 900, 700, 300, 61, 12, 3, 0][i]),
}));
// One about no project at all.
items.push({ item: 'i9', kind: 'interrupted', session: 's-none', todo: '', choices: ['retry', 'dismiss'], method: '', level: 'notify', via: [], atMs: ago(2), names: { source: '', label: 'Scratch' } });
items.push({ item: 'i10', kind: 'gate', project: 'p1', task: 't-p1-2', todo: '', choices: ['approve', 'deny'], method: '', level: 'notify', via: [], atMs: ago(5), asked: { source: 'agent', tool: 'Bash', text: 'cargo test' } });

const sessions = ['working', 'working', 'blocked', 'error', 'stalled', 'idle', 'working', 'done', 'error', 'ended', 'working', 'working'].map((state, i) => ({
  id: `s${i}`,
  address: `agent:me/s${i}`,
  kind: 'agent',
  client: i % 2 ? 'codex' : 'claude',
  label: title(i),
  terminal: `t${i}`,
  cwd: i % 5 === 1 ? '/tmp' : projects[i % 3].path,
  state,
  status: { state: 'working', progress: i % 4 === 0 ? 40 : null, message: i % 2 ? 'Running the tests' : null },
  startedAtMs: ago(100 + i * 77),
  endedAtMs: state === 'ended' ? ago(5) : null,
  purpose: title(i),
  ...(i >= 10 ? { remote: true, device: 'd2', who: 'Ana', machine: 'ana-mac', run: i === 10 ? 'rx' : null, address: i === 10 ? 'agent:d2/s10' : null } : {}),
}));
const mates = sessions.filter((s) => s.remote);
mates.push({ ...mates[0], id: 'sm1', state: 'ended', endedAtMs: ago(9), task: 't-p1-1' });
mates.push({ ...mates[0], id: 'sm2', state: 'blocked', client: 'a-long-client', task: 't-p1-0', run: null });

const docs = titles.map((t, i) => ({
  project: 'p1', id: `d${i}`, slug: `d${i}`, handle: `d${i}`, title: t, scope: 'team', status: ['draft', 'accepted', 'draft'][i % 3],
  rev: 1, bytes: 1, unreviewed: false, conflicted: false, links: [], openProposals: 0, updatedBy: 'human:me', updatedMs: ago([0, 5, 800, 9000, 300000][i % 5]), order: i,
}));
const followups = Array.from({ length: 9 }, (_, i) => ({
  id: `f${i}`, title: title(i), owner: 'human:me', session: `s${i % 4}`, createdBy: 'agent', origin: 'agent', state: 'open',
  project: i % 3 ? PROJECTS[i % 7] : null, task: i % 4 === 1 ? `t-${PROJECTS[i % 7]}-${i % 7}` : null, createdMs: ago([0, 9, 700, 300000][i % 4]), updatedMs: ago(3),
}));
const watches = [0, 1].map((i) => ({ id: `w${i}`, title: title(i), what: 'the release', state: i ? 'asking' : 'live' }));
const lines = [0, 1, 2, 3].map((i) => ({
  n: i, role: 'report', text: '', atMs: ago([1, 90, 3000, 200][i]),
  refs: { kind: 'session', session: `s${i}`, state: i % 2 ? 'failed' : 'done', project: i === 2 ? null : PROJECTS[i], task: i === 2 ? null : `t-${PROJECTS[i]}-${i}` },
}));
const say = (i) => ({
  kind: 'ready', item: null, project: PROJECTS[i % 4], task: null, run: `r${i}`, key: null, title: title(i),
  projectName: ['audio-book', 'web', 'a-very-long-project-name-indeed', null][i % 4], say: i % 2 ? 'Ready to land since yesterday evening, with two findings' : 'Failed', atMs: ago(60),
});
lines.push({
  n: 9, role: 'brief', text: '', atMs: ago(1),
  refs: { brief: { day: iso(0), atMs: ago(1), headline: 'Three need you', sections: [
    { part: 'needs', title: 'Needs you', entries: [0, 1, 2].map(say), total: 3 },
    { part: 'trouble', title: 'Stuck', entries: [4, 6].map(say), total: 2 },
  ] } },
});

export const snapshot = {
  core: { state: 'connected', session: 'columns', version: '1.0.37', socket: '' },
  epoch: 1,
  seq: 1,
  lists: {
    projects, tasks, runs, docs, followups, watches, sessions: sessions.filter((s) => !s.remote), teammates: mates,
    terminals: sessions.map((s, i) => ({ id: `t${i}`, name: 'zsh', argv: ['zsh', title(i)], state: 'live', cwd: s.cwd, startedAtMs: ago(50) })),
    channels: [], claims: [], memory: [],
  },
  overseer: { conversation: { id: 'c1' }, lines, items, willing: true, leads: [], machine: null },
};

// ------------------------------------------------------------- the core's answers

const progress = (completed, scope) => ({
  total: scope, completed, canceled: 0, scope, open: scope - completed, openUnassigned: 0, openTriage: 0,
  points: { scope, done: completed, open: 1, unestimated: 0 },
});
const weekRow = (i) => ({
  id: `t-p1-${i}`, title: title(i), priority: PRIORITY[i % 7], status: STATUS[i % 7], state: 'open',
  estimate: [1, null, 13, 0.5][i % 4], due: [null, iso(2), null, iso(-12), null][i % 5], new: i % 4 === 2,
});
const container = (id, kind, t, extra = {}) => ({
  id, kind, title: t, status: 'working', state: 'open', project: kind === 'milestone' ? 'c-p1' : null, lead: kind === 'project' ? 'human:me' : null,
  assessment: { id, status: 'on_track', daysLeft: 9, reasons: [], progress: progress(3, 12), isNext: false }, ...extra,
});
const action = (i) => ({
  task: `t-p1-${i}`, title: title(i), project: 'c-p1', milestone: 'm-p1', assignee: ['human:me', 'human:a-long-teammate-name'][i % 2],
  fromStatus: 'backlog', toStatus: 'ready', estimate: [1, null, 13][i % 3], overCapacity: i % 2 === 1,
});
const message = (i) => ({
  id: `msg${i}`, thread: `msg${i}`, from: ['human:d2', 'agent:me/s1', 'human:me'][i % 3], to: ['human:me'], kind: 'message', body: title(i),
  urgent: false, blocking: false, createdAtMs: ago([0, 40, 900, 200000][i % 4]), who: ['Ana', null, 'Bartholomew Longname'][i % 3], origin: i % 3 ? null : 'team',
});
const connection = (i) => ({
  id: `x${i}`, team: 'tm', project: 'p1', device: 'd2', who: ['Ana', 'Bartholomew Longname'][i % 2], from: 'agent:d2/s', to: 'agent:me/s1',
  mode: 'ask', state: ['allowed', 'denied', 'allowed', 'asked', 'ended'][i % 5], by: ['person', 'overseer', 'setting', null, 'person'][i % 5], said: title(i), count: 1,
  atMs: ago(50), lastMs: ago([1, 50, 3000, 2, 9000][i % 5]),
});
const devices = [
  { id: 'd1', name: 'My Mac', me: true, online: true },
  { id: 'd2', name: 'Ana', me: false, online: true, seenMs: ago(0) },
  { id: 'd3', name: 'Bartholomew Longname and his second studio Mac', me: false, online: false, seenMs: ago(9000) },
];

const settings = { appearance: 'dark' };
/** What each host command and core method answers; one not here is refused, as an old core would. */
export const answers = {
  commands: {
    launch_options: {}, panel_files: { dir: '/Users/me/app/panels', files: [{ name: 'timeline', path: '/Users/me/app/panels/timeline/panel.tsx', mtime: 1, stamp: 1 }] }, settings_get: { settings, personal: settings, shipped: settings, error: null, file: '' },
    onboarding_state: { done: true, step: null }, update_state: { state: 'current' }, invite_take: null, run_log: [], setup_scan: null,
    hub_list: [
      { id: 'a', name: 'Today', kind: 'panel', summary: 'What landed today.', author: 'me', installed: true },
      { id: 'b', name: 'Review queue', kind: 'panel', summary: LONG, author: 'me', installed: false },
      { id: 'c', name: 'Dusk', kind: 'theme', summary: 'A theme.', author: 'me', installed: true },
    ],
  },
  methods: {
    'task.query': { tasks: tasks.filter((t) => t.fields.kind === 'task'), groups: [], total: 42 },
    'planning.week': {
      person: 'human:me', you: { person: 'human:me', names: [] }, today: iso(0), capacity: 20,
      sections: [
        { milestone: 'm-p1', title: 'Beta', project: 'c-p1', due: iso(3), daysLeft: 3, status: 'on_track', progress: progress(3, 12), thisWeek: true, rows: [0, 1, 2, 3].map(weekRow) },
        { milestone: 'm-p2', title: LONG, project: 'c-p1', due: null, daysLeft: null, status: 'unscheduled', progress: progress(0, 128), thisWeek: false, rows: [4, 5, 6].map(weekRow) },
      ],
      totals: { open: 7, thisWeek: 4, overdue: 1, new: 1, pointsThisWeek: 9 },
    },
    'planning.allocation': {
      today: iso(0),
      projects: [
        { project: 'c-p1', title: 'audio-book launch', outcome: 'allocate', gaps: [], actions: [0, 1, 2, 5].map(action), skipped: [{ task: 'x', reason: 'triage' }] },
        { project: 'c-p2', title: 'web launch', outcome: 'blocked', blockReason: 'no_lead', gaps: [], actions: [], skipped: [] },
      ],
      people: [
        { person: 'human:me', capacity: 10, points: 4, planned: 9, tasks: [], unestimated: 1, over: false },
        { person: 'human:a-long-teammate-name', capacity: null, points: 12, planned: 20, tasks: [], unestimated: 0, over: true },
      ],
      totals: { actions: 4, blockedProjects: 1, skipped: 1 },
    },
    'planning.runs': {
      runs: [{
        id: 1, project: 'p1', atMs: ago(900), day: iso(0), trigger: 'daily', assigned: 2, failed: 1, projects: [],
        items: [0, 1, 2].map((i) => ({ ...action(i), outcome: i === 1 ? 'failed' : 'assigned', note: i === 1 ? 'task changed' : null })),
      }],
    },
    'planning.progress': { today: iso(0), containers: [container('c-p1', 'project', 'audio-book launch', { start: iso(-9), due: iso(9) }), container('m-p1', 'milestone', 'Beta'), container('c-none', 'project', LONG)] },
    'planning.rubric': { today: iso(0), milestones: [{ id: 'm-p1', title: 'Beta', status: 'on_track', rubric: { valid: false, score: 0, gaps: ['no_target_date'] } }] },
    'planning.audit': { today: iso(0), warnings: [], counts: {} },
    'message.inbox': { recipient: 'human:me', items: [0, 1, 2, 3, 4, 5, 6].map((i) => ({ delivery: { id: `dl${i}`, message: `msg${i}`, recipient: 'human:me', via: 'direct', state: i % 3 === 1 ? 'read' : 'held', updatedAtMs: ago(1) }, message: message(i) })) },
    'team.members': { teams: [{ team: 'tm', name: 'Team', me: 'd1', devices, server: 'x' }] },
    'team.devices': { devices },
    'team.projects': { machine: 'd1', projects: [{ project: 'p1', name: 'audio-book', by: 'you', here: true, waiting: 0 }, { project: 'p9', name: 'a-teammate-project-with-a-long-name', by: 'Ana', here: false, waiting: 0 }] },
    'connection.list': { connections: [0, 1, 2, 3, 4].map(connection) },
    'connection.policy': { teams: [{ team: 'tm', mode: 'ask', rules: '' }] },
    'project.scripts': {
      path: '/Users/me/audio-book',
      scripts: [
        { name: 'dev', command: 'zsh', cwd: '/Users/me/audio-book', source: 'package', file: 'package.json', body: 'vite' },
        { name: 'build:everything', command: 'npm run build', cwd: '/Users/me/audio-book/apps/web', source: 'package', file: 'package.json', body: LONG },
        { name: 'test', command: 'npm test', cwd: '/Users/me/audio-book/packages/a-long-package-name', source: 'package', file: 'package.json' },
      ],
    },
    'doc.source.get': { project: 'p1', kind: 'core' },
    'chat.list': { chats: [] },
    'skill.list': { skills: [0, 1, 2, 3, 4].map((i) => ({ name: title(i), description: i % 2 ? LONG : 'Short', path: `/skills/${i}`, source: i < 3 ? 'user' : 'project', runs: i % 2 === 0, overseer: i % 3 === 0 })) },
    'run.diff': { files: [0, 1, 2, 3].map((i) => ({ path: `src/${i % 2 ? 'a/much/longer/path/to/the/' : ''}file${i}.ts`, status: ['modified', 'added', 'deleted', 'modified'][i], additions: [1, 1204, 0, 33][i], deletions: [0, 12, 480, 7][i], binary: false, hunks: [] })), truncated: false },
    'chat.search': { chats: [0, 1, 2, 3].map((i) => ({ id: `ch${i}`, title: title(i), snippet: i % 2 ? 'said so' : null, updatedAtMs: ago([0, 50, 900, 300000][i]) })), partial: false },
    'task.history': { events: [] },
    'reaction.list': { reactions: [] },
  },
};
