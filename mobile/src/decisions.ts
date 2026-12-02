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

function label(choice: string): string {
  return LABEL[choice] ?? choice.charAt(0).toUpperCase() + choice.slice(1);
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

function choices(item: Waiting, skip: ReadonlySet<string> = new Set()) {
  return item.choices
    .filter((c) => !skip.has(c))
    .map((choice) => ({
      label: label(choice),
      tone: tone(choice),
      answer: { choice },
    }));
}

export function decisionCard(item: Waiting): DecisionCard {
  const runId = item.run ?? null;
  const asked = item.asked?.text ?? '';

  if (item.kind === 'gate') {
    const tool = item.asked?.tool ?? null;
    if (tool !== null && tool !== '') {
      return {
        kind: 'approval',
        title: `Allow ${tool}?`,
        body: '',
        code: asked === '' ? null : asked,
        actions: choices(item),
        freeText: false,
        runId,
      };
    }
    const action = item.gateType === 'overseer-action';
    return {
      kind: action ? 'action' : 'question',
      title: action ? 'The Overseer wants to' : `${askerOf(item)} asks`,
      body: asked === '' ? item.todo : asked,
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
      body: asked === '' ? item.todo : asked,
      code: null,
      actions: [],
      freeText: true,
      runId,
    };
  }

  return {
    kind: 'run',
    title: RUN_TITLE[item.kind] ?? item.kind,
    body: item.todo,
    code: null,
    // Send back needs the reason in words; the run screen asks for it.
    actions: choices(item, new Set(['send-back'])),
    freeText: false,
    runId,
  };
}
