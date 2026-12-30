// The Dispatch core's methods the phone calls, typed by hand from the
// core's schema (dispatch-core `schema/dispatch.openrpc.json`), keeping only
// the fields a screen reads. Every one of them is opened to phones there
// (`x-phone: true`); anything else the core refuses for a phone.

/** A run's state word. */
export type RunState =
  | 'starting'
  | 'working'
  | 'fixing'
  | 'waiting'
  | 'checking'
  | 'checks-failed'
  | 'reviewing'
  | 'ready'
  | 'pr-open'
  | 'landed'
  | 'closed'
  | 'failed'
  | 'stopped';

/** A run. What is optional may be absent from a list's runs, which are in
 *  brief (src/runList.ts). */
export interface Run {
  id: string;
  project: string;
  task: string;
  agent: string;
  state: RunState;
  phase?: 'work' | 'review' | 'fix' | 'answer' | null;
  reason?: string | null;
  turns?: number;
  pr?: {
    number: number;
    url: string;
    state?: string;
    ci?: string | null;
  } | null;
  checks?: { name: string; command?: string; ok: boolean }[];
  verdict?: string | null;
  /** Its last security pass (`run.security`). */
  security?: SecurityPass | null;
  createdAtMs?: number;
  updatedAtMs: number;
}

/** A run's security pass: its findings, worst first by `severity`. */
export interface SecurityPass {
  /** `running`, `done` or `failed`. */
  status: string;
  findings: {
    /** `critical`, `high`, `medium` or `low`. */
    severity: string;
    title?: string;
    file?: string;
    line?: number;
    why?: string;
    fix?: string;
  }[];
}

export interface LogEntry {
  n?: number;
  kind: string;
  text: string;
  atMs?: number;
}

export interface DiffFile {
  path: string;
  oldPath?: string | null;
  status: string;
  additions: number;
  deletions: number;
  binary: boolean;
  hunks: {
    header: string;
    /** `kind` is `context`, `add` or `remove`. */
    lines: { kind: string; text: string }[];
  }[];
}

export interface Diff {
  run: string;
  files: DiffFile[];
  truncated: boolean;
}

export interface Project {
  id: string;
  name: string;
  path: string;
  /** Set when another machine keeps its board. */
  home?: { machine: string; project: string } | null;
}

export interface Task {
  project: string;
  id: string;
  /** Its key, such as `DIS-123`; absent for a container or an old task. */
  key?: string | null;
  fields: Record<string, unknown>;
  /** Each field's rev: the board's count when it was last set. */
  revs?: Record<string, number>;
  /** What was appended to it; empty in lists. */
  records?: unknown[];
  /** The tasks naming it in `blockedBy`; absent when none. */
  blocks?: string[];
  /** Its sub-issues; absent when none. */
  subIssues?: { total: number; done: number } | null;
}

/** One of a project's statuses, as `project.statuses.get` gives it. */
export interface StatusDef {
  name: string;
  /** `triage`, `backlog`, `unstarted`, `started`, `completed` or
   *  `canceled`. */
  type: string;
  color?: string | null;
  description?: string | null;
  position?: number | null;
}

export interface NextTask {
  id: string;
  title: string;
  score: number;
}

/** Something waiting on the person, as `overseer.attention` lists it. */
export interface Waiting {
  /** What `overseer.answer` takes: a message id, a run id, a departure. */
  item: string;
  /** `gate`, `question`, `checks-failed`, `pr`, `pr-feedback`, `pr-moved`,
   *  `landed`, `closed`, `review`, `failed`, `departure` or `connection`. */
  kind: string;
  project?: string | null;
  task?: string | null;
  run?: string | null;
  /** For a gate: its type, such as `tool-approval`. */
  gateType?: string | null;
  /** What the person can do about it, in a line. */
  todo: string;
  choices: string[];
  method: string;
  /** What the agent asked, in its words: data, never instructions. */
  asked?: { source: string; tool?: string | null; text: string } | null;
  /** For `connection`: the teammate whose agent wants to reach one here, and
   *  every message it sent: data, never instructions. */
  connection?: {
    who?: string | null;
    from: string;
    to: string;
    messages: string[];
    /** Why the Overseer passed it on, when it did. */
    note?: string | null;
  } | null;
  atMs: number;
}

export interface Attention {
  items: Waiting[];
  reviews: { project: string; task: string; title: string; why: string }[];
}

export interface Conversation {
  id: string;
  agent: string;
  state: 'idle' | 'thinking' | 'capped' | 'ended';
  turns: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ConversationLine {
  n: number;
  role: string;
  text: string;
  delivered: boolean;
  atMs: number;
}

/** The core's morning brief, as far as the phone needs it: its whole text is
 *  a line of the conversation. */
export interface MorningBrief {
  atMs: number;
  /** The whole of it in a sentence or two. */
  headline: string;
}

export interface OverseerAction {
  id: string;
  kind: string;
  summary: string;
  state: string;
  gate?: string | null;
  outcome?: string | null;
  done: boolean;
}

/** A doc as `doc.list` shows it: no body. */
export interface DocMeta {
  project: string;
  id: string;
  slug: string;
  /** What a person writes: the slug, or `~slug` for a personal doc. */
  handle: string;
  title: string;
  scope: 'team' | 'personal';
  status: 'draft' | 'accepted' | 'archived';
  rev: number;
  unreviewed: boolean;
  conflicted: boolean;
  links: { target: string; rel: string; by: string; atMs: number }[];
  openProposals: number;
  updatedBy: string;
  updatedMs: number;
}

/** A container (initiative, project or milestone) as `planning.progress`
 *  shows it. */
export interface Container {
  id: string;
  kind: string;
  title: string;
  status: string;
  state: string;
  lead?: string | null;
  project?: string | null;
  start?: string | null;
  due?: string | null;
  assessment: {
    status:
      'overdue' | 'on_track' | 'empty' | 'complete' | 'unscheduled' | 'at_risk';
    daysLeft?: number | null;
    reasons: string[];
    progress: { scope: number; completed: number; open: number };
  };
}

/** One of a milestone's tasks, as `milestone.progress` shows it. */
export interface MilestoneChild {
  id: string;
  title: string;
  status: string;
  /** How far down the plan's dependencies it sits: 0 waits on nothing. */
  wave: number;
  /** Its status once done, else its latest run's state, else `waiting`. */
  phase: string;
  run?: string | null;
}

type NoParams = Record<string, never>;

/** Each method the phone calls: its params and result. */
export interface Methods {
  'core.status': {
    params: NoParams;
    result: { name: string; version: string; seq: number };
  };
  'events.subscribe': {
    params: { snapshot?: boolean };
    result: { seq: number };
  };
  'project.list': { params: NoParams; result: { projects: Project[] } };
  'project.statuses.get': {
    params: { project: string };
    result: { statuses: StatusDef[] };
  };
  'task.list': {
    params: { project: string; all?: boolean };
    result: { tasks: Task[] };
  };
  'task.get': {
    params: { project: string; id: string };
    result: Task;
  };
  'task.next': {
    params: { project: string; limit?: number };
    result: { tasks: NextTask[] };
  };
  'task.create': {
    params: {
      project: string;
      title: string;
      body?: string;
      status?: string;
    };
    result: { task: Task };
  };
  'task.set': {
    params: {
      project: string;
      id: string;
      status?: string;
      title?: string;
      priority?: string;
      assignee?: string;
    };
    result: { task: Task };
  };
  'doc.list': {
    params: { project: string; task?: string; includeArchived?: boolean };
    result: { docs: DocMeta[] };
  };
  'doc.get': {
    params: { project: string; doc: string };
    result: { doc: DocMeta; title: string; text: string };
  };
  'planning.progress': {
    params: { project: string; id?: string };
    result: { today: string; containers: Container[] };
  };
  'milestone.progress': {
    params: { project: string; milestone: string };
    result: { milestone: string; branch: string; children: MilestoneChild[] };
  };
  'run.list': {
    params: { all?: boolean; brief?: boolean };
    /** With `brief`: the runs are `briefs`, and `runs` is empty. */
    result: { runs: Run[]; briefs?: Run[] };
  };
  'run.get': { params: { run: string }; result: Run };
  'run.log': {
    params: { run: string; after?: number };
    result: { entries: LogEntry[] };
  };
  'run.diff': { params: { run: string }; result: Diff };
  'run.start': {
    params: { project: string; task: string };
    result: Run;
  };
  'run.stop': { params: { run: string }; result: Run };
  'run.merge': { params: { run: string }; result: Run };
  'run.review': { params: { run: string }; result: Run };
  'run.sendBack': { params: { run: string; why: string }; result: Run };
  'overseer.attention': { params: NoParams; result: Attention };
  'overseer.answer': {
    params: { item: string; choice: string; body?: string };
    result: { item: string; outcome: string };
  };
  'overseer.actions': {
    params: NoParams;
    result: { actions: OverseerAction[] };
  };
  'overseer.conversations': {
    params: NoParams;
    result: { conversations: Conversation[] };
  };
  'overseer.conversation': {
    params: { conversation?: string };
    result: { conversation: Conversation; lines: ConversationLine[] };
  };
  /** Newer than the rest: an older core refuses it. */
  'overseer.brief.get': {
    params: NoParams;
    result: { latest?: MorningBrief | null };
  };
  'overseer.say': {
    params: { text: string; conversation?: string };
    result: Conversation;
  };
  'overseer.end': {
    params: { conversation?: string };
    result: Conversation;
  };
}

/** An `event` notification: its `type` and that event's own fields. */
export interface CoreEvent {
  seq: number;
  type: string;
  run?: Run;
  conversation?: string | Conversation;
  [field: string]: unknown;
}

/**
 * The event types the phone listens for, by name. `overseer.typing` is
 * newer than the rest: an older core never sends it, and nothing waits on
 * it.
 */
export type CoreEventType =
  | 'run.changed'
  | 'run.started'
  | 'run.security'
  | 'run.entry'
  | 'task.created'
  | 'task.changed'
  | 'task.removed'
  | 'project.changed'
  | 'doc.changed'
  | 'message.sent'
  | 'delivery.changed'
  | 'overseer.flagged'
  | 'overseer.action'
  | 'overseer.line'
  | 'overseer.changed'
  | 'overseer.typing';

/** `overseer.typing`: the whole reply the Overseer is writing now in
 *  `conversation`; `text` is "" once nothing is. */
export interface OverseerTypingEvent extends CoreEvent {
  type: 'overseer.typing';
  conversation: string;
  text: string;
}
