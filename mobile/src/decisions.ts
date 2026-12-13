import type { Waiting } from './core';

// What a Needs you card shows and what each of its buttons sends, worked out
// from one item the core says waits on this person (`overseer.attention`),
// with no React in sight, so tests can pin it down. Every answer goes to
// `overseer.answer` with the item and the choice, the same call the
// Overseer makes. The screen (app/(tabs)/index.tsx) only draws this.

/** The events after which what waits on the person may have changed. */
export const ATTENTION_EVENTS = [
  'overseer.flagged',
  'message.sent',
  'delivery.changed',
  'run.changed',
];

type DecisionKind = 'approval' | 'action' | 'question' | 'run';

/** One answer: a choice the core offered, and words for a question. */
export interface Answer {
  choice: string;
  body?: string;
}

interface DecisionAction {
  label: string;
  tone: 'primary' | 'plain' | 'danger';
  answer: Answer;
}

export interface DecisionCard {
  kind: DecisionKind;
  title: string;
  /** The question or what happened, in words; empty when the code says it. */
  body: string;
  /** A command, a path or the tool input, shown in mono; null when none. */
  code: string | null;
  actions: DecisionAction[];
  /** True when an answer in the person's own words is accepted. */
  freeText: boolean;
  runId: string | null;
}

/** Words for a tool approval's choices: how long the allowance lasts. */
const APPROVAL_LABEL: Record<string, string> = {
  approve: 'Allow once',
  allow: 'Allow once',
  'approve-session': 'Allow for run',
};

/** Words for a choice word the core uses. */
const LABEL: Record<string, string> = {
  approve: 'Allow',
  'approve-session': 'Allow for run',
  allow: 'Allow',
  deny: 'Deny',
  confirm: 'Confirm',
  cancel: 'Cancel',
  merge: 'Merge',
  'send-back': 'Send back',
  retry: 'Retry',
  dismiss: 'Dismiss',
  grant: 'Grant',
};

const PRIMARY = new Set(['approve', 'allow', 'confirm', 'merge', 'grant']);
const DANGER = new Set(['deny', 'cancel']);

function label(choice: string, approval = false): string {
  return (
    (approval ? APPROVAL_LABEL[choice] : undefined) ??
    LABEL[choice] ??
    choice.charAt(0).toUpperCase() + choice.slice(1)
  );
}

function tone(choice: string): DecisionAction['tone'] {
  if (PRIMARY.has(choice)) return 'primary';
  if (DANGER.has(choice)) return 'danger';
  return 'plain';
}

/** A title for what a run needs, by the core's kind word. */
const RUN_TITLE: Record<string, string> = {
  review: 'Ready to merge',
  pr: 'Pull request open',
  'pr-feedback': 'Pull request has comments',
  'pr-moved': 'Pull request changed',
  'checks-failed': 'Checks failed',
  failed: 'Run failed',
  landed: 'Merged',
  closed: 'Pull request closed',
  departure: 'A device left your team',
};

/** Who is asking, in words: a run, the Overseer, or a session. */
export function askerOf(item: Waiting): string {
  if (item.run !== undefined && item.run !== null) return 'A run';
  if (item.todo.startsWith('The Overseer')) return 'The Overseer';
  return 'A session';
}

function choices(
  item: Waiting,
  skip: ReadonlySet<string> = new Set(),
  approval = false
) {
  return item.choices
    .filter((c) => !skip.has(c))
    .map((choice) => ({
      label: label(choice, approval),
      tone: tone(choice),
      answer: { choice },
    }));
}

/** A command with each absolute path inside run `run`'s own worktree made
 *  relative to it: `/Users/me/…/worktrees/r-1/src/a.ts` reads `src/a.ts`,
 *  the worktree itself `.`. Only a whole path token that starts with `/`
 *  and names this run's worktree changes, never a URL or other text, so
 *  what is approved reads as what runs. */
export function shortPaths(text: string, run: string | null): string {
  if (run === null || run === '') return text;
  const id = run.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const root = new RegExp(
    `(^|[\\s'"\`=])/[^\\s'"\`:]*/worktrees/${id}(?:(/)(?=[^\\s'"\`])|/?(?=[\\s'"\`]|$))`,
    'g'
  );
  return text.replace(root, (_m, lead: string, inner?: string) =>
    inner === undefined ? `${lead}.` : lead
  );
}

/**
 * The card for one item. `taskTitle` is the title of the task it is about,
 * when known: the core's own `todo` line names ids, never shown.
 */
export function decisionCard(
  item: Waiting,
  taskTitle: string | null = null
): DecisionCard {
  const runId = item.run ?? null;
  const asked = item.asked?.text ?? '';
  const about = taskTitle ?? '';

  if (item.kind === 'gate') {
    const tool = item.asked?.tool ?? null;
    if (tool !== null && tool !== '') {
      return {
        kind: 'approval',
        title: `Allow ${tool}?`,
        body: about,
        code: asked === '' ? null : shortPaths(asked, runId),
        actions: choices(item, new Set(), true),
        freeText: false,
        runId,
      };
    }
    const action = item.gateType === 'overseer-action';
    return {
      kind: action ? 'action' : 'question',
      title: action ? 'The Overseer wants to' : `${askerOf(item)} asks`,
      body: asked === '' ? about : asked,
      code: null,
      actions: choices(item),
      freeText: false,
      runId,
    };
  }

  if (item.kind === 'question') {
    // A free question: answered in words, sent as its `reply` choice.
    return {
      kind: 'question',
      title: `${askerOf(item)} asks`,
      body: asked === '' ? about : asked,
      code: null,
      actions: [],
      freeText: true,
      runId,
    };
  }

  return {
    kind: 'run',
    title: RUN_TITLE[item.kind] ?? item.kind,
    body: about,
    code: null,
    // Send back needs the reason in words; the run screen asks for it.
    actions: choices(item, new Set(['send-back'])),
    freeText: false,
    runId,
  };
}
