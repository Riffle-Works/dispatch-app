// The fake core's state: one run and the Overseer out of usage, one run at work.
import { emit } from '@tauri-apps/api/event';

const NOW = Date.now();
const M = 60_000;
const P = 'p-app';

/** The next 4 PM here: when the fixture's limits reset. */
const fourPm = (() => {
  const d = new Date(NOW);
  d.setHours(16, 0, 0, 0);
  if (d.getTime() <= NOW) d.setDate(d.getDate() + 1);
  return d.getTime();
})();

const task = (id: string, key: string, title: string) => ({
  project: P,
  id,
  key,
  fields: { title, status: 'started', priority: 'medium', kind: 'task' },
  revs: {},
  records: [],
  pending: false,
});

const run = (id: string, t: string, state: string, extra: Record<string, unknown> = {}) => ({
  id,
  project: P,
  task: t,
  agent: 'claude',
  adapter: 'claude',
  mode: 'auto',
  state,
  phase: null,
  round: 0,
  costUsd: 0,
  turns: 42,
  tokens: 318_000,
  checks: [],
  writes: [],
  asked: [],
  waitingOn: [],
  createdAtMs: NOW - 50 * M,
  updatedAtMs: NOW - 4 * M,
  worktree: { path: `/tmp/worktrees/${id}`, branch: `dispatch/${t}-${id}`, base: 'main' },
  ...extra,
});

const state = {
  usage: { retryAtReset: false },
  runs: [
    run('r-1', 't-1', 'failed', {
      reason: "Claude Code: You've hit your limit · resets 4pm",
      failure: { kind: 'usage-limit', resetsAtMs: fourPm },
    }),
    run('r-2', 't-2', 'working', { updatedAtMs: NOW - M }),
  ] as Record<string, unknown>[],
  conversation: {
    id: 'o-1',
    agent: 'claude',
    model: null,
    state: 'idle',
    project: null,
    outOfUsage: { failedAtMs: NOW - 3 * M, resetsAtMs: fourPm } as Record<string, unknown> | null,
  },
};

const items = () => [
  ...state.runs
    .filter((r) => (r.failure as { kind?: string } | null)?.kind === 'usage-limit')
    .map((r) => ({
      item: r.id,
      kind: 'usage-limit',
      project: P,
      task: r.task,
      run: r.id,
      todo: 'The run on APP-31 (project dispatch-app) stopped: its agent ran out of usage (resets 4:00 PM). Answer: retry, or stop.',
      choices: ['retry', 'stop'],
      method: 'run.retry',
      atMs: NOW - 4 * M,
    })),
  ...(state.conversation.outOfUsage
    ? [
        {
          item: 'o-1',
          kind: 'usage-limit',
          todo: 'The Overseer ran out of usage (resets 4:00 PM). Answer: retry, or stop.',
          choices: ['retry', 'stop'],
          method: 'overseer.retry',
          atMs: NOW - 3 * M,
        },
      ]
    : []),
];

const lines = [
  { n: 1, role: 'user', text: 'Land APP-28 once its checks pass.', delivered: true, atMs: NOW - 20 * M },
  {
    n: 2,
    role: 'assistant',
    text: 'APP-28 is checking. APP-31 stopped: its agent ran out of usage.',
    delivered: true,
    atMs: NOW - 4 * M,
  },
  {
    n: 3,
    role: 'report',
    text: 'The run on APP-31 stopped: its agent ran out of usage.',
    delivered: true,
    atMs: NOW - 4 * M,
    refs: { kind: 'usage-limit', item: 'r-1', run: 'r-1', task: 't-1', project: P, choices: ['retry', 'stop'] },
  },
];

const overseer = () => ({
  conversation: { ...state.conversation },
  lines,
  items: items(),
  willing: true,
  leads: [],
  machine: null,
});

export const snapshot = () => ({
  core: { state: 'connected' },
  epoch: 1,
  seq: 1,
  lists: {
    projects: [{ id: P, name: 'dispatch-app', path: '~/Sites/dispatch-app' }],
    tasks: [task('t-1', 'APP-31', 'Out of usage: Try again button'), task('t-2', 'APP-28', 'Drag a task across the week')],
    runs: state.runs,
  },
  overseer: overseer(),
});

const push = () => {
  void emit('core://lists', { ...snapshot(), seq: Date.now(), whole: true });
  void emit('core://overseer', overseer());
};

export function answer(method: string, params: Record<string, unknown>): unknown {
  switch (method) {
    case 'usage.settings':
      return state.usage;
    case 'usage.configure':
      state.usage = { retryAtReset: Boolean(params.retryAtReset) };
      return state.usage;
    case 'run.retry':
      state.runs = state.runs.map((r) => (r.id === params.run ? { ...r, state: 'working', failure: null } : r));
      push();
      return state.runs.find((r) => r.id === params.run);
    case 'overseer.retry':
      state.conversation.outOfUsage = null;
      push();
      return state.conversation;
    case 'run.log':
      return {
        entries: [
          { n: 1, kind: 'assistant', text: 'Adding Try again to the run page.', phase: 'work', atMs: NOW - 6 * M },
          { n: 2, kind: 'error', text: "You've hit your limit · resets 4pm", phase: 'work', atMs: NOW - 4 * M },
        ],
      };
    case 'run.diff':
      return { run: params.run, base: 'main', head: 'main', files: [] };
    case 'task.history':
      return { changes: [] };
    case 'comment.list':
      return { threads: [] };
    case 'message.inbox':
      return { items: [] };
    default:
      // As a core without it would: each view handles the refusal.
      throw new Error(`${method}: not in the fixture`);
  }
}
