// What became of each thing the person said to the Overseer: on its way,
// thought about, waiting on an ask, answered, or failed and why. Read from the
// lines (a reply or an error after it) and the conversation's state, since the
// core marks no line as answered. Pure, for node --test.

import { type Limit, outOfUsageWords } from '../../lib/usage.ts';

/** Why a turn failed, in a person's words. */
export type Failure =
  | { kind: 'out-of-usage'; words: string }
  | { kind: 'busy'; words: string }
  | { kind: 'signed-out'; words: string }
  | { kind: 'error'; words: string };

export type MessageState =
  /** Just sent, no turn yet (a short grace before it counts as unanswered). */
  | { kind: 'sent' }
  /** In line behind the turn running now. */
  | { kind: 'queued' }
  | { kind: 'thinking' }
  /** The turn stopped on an ask (`gate`, the core's `waitingOn`). */
  | { kind: 'waiting'; gate: string | null }
  | { kind: 'failed'; failure: Failure }
  /** Nothing came of it and nothing is running. */
  | { kind: 'unanswered' }
  | { kind: 'answered' };

/** The line fields this reads. */
export type TurnLine = { n: number; role: string; text: string; atMs: number; delivered?: boolean };
export type TurnConversation = {
  state: string;
  waitingOn?: string | null;
  signedOut?: boolean;
  /** Set by the core while its agent is out of usage, with when it resets. */
  outOfUsage?: Limit | null;
};

const SIGNED_OUT = /not logged in|failed to authenticate|please run \/login|invalid api key|authentication_error|sign in again|log in again/i;
const OUT_OF_USAGE = /usage limit|hit your (?:\w+[ -])*limit|limit (?:reached|exceeded)|out of (?:extra )?usage|credit balance is too low|quota/i;
const BUSY = /rate.?limit|overloaded|too many requests|\b429\b|\b529\b/i;

/** `Dec 18, 9 PM` (minutes only when they are not :00). */
function when(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    ...(d.getMinutes() ? { minute: '2-digit' } : {}),
  });
}

/** When a usage limit resets, as the agent said it: an epoch after `|`
 *  (Claude Code's `usage limit reached|1766106000`), else its own words
 *  after "resets" (`resets Dec 18, 9pm`). */
export function resetsOf(text: string): string | null {
  const epoch = /\|(\d{10,13})\b/.exec(text);
  if (epoch) {
    const n = Number(epoch[1]);
    return when(n < 1e12 ? n * 1000 : n);
  }
  const said = /\bresets?\s+(?:at\s+|on\s+)?([^.()\n·|]+)/i.exec(text);
  if (!said) return null;
  const s = said[1].trim().replace(/\s+/g, ' ');
  return s === '' ? null : s;
}

/** An error line's failure, said plainly: `Out of usage. Resets Dec 18, 9 PM.` */
export function failureOf(text: string): Failure {
  if (SIGNED_OUT.test(text)) return { kind: 'signed-out', words: 'Not signed in.' };
  if (OUT_OF_USAGE.test(text)) {
    const at = resetsOf(text);
    return { kind: 'out-of-usage', words: at ? `Out of usage. Resets ${at}.` : 'Out of usage.' };
  }
  if (BUSY.test(text)) return { kind: 'busy', words: 'Too busy right now. Try again in a minute.' };
  const plain = text
    .replace(/^(?:System|Error):\s*/i, '')
    .replace(/\s*\((?:[a-z]{1,2})-[0-9a-f]{6,}\)/g, '')
    .trim();
  return { kind: 'error', words: plain === '' ? 'It failed.' : plain };
}

/** Each person line's state by its `n`, and the error lines those states
 *  already say (`said`), which the chat then leaves out. A turn answers every
 *  person line before its reply; an error ends them all. `now` and `graceMs`
 *  decide when a line no turn took counts as unanswered. */
export function messageStates(
  lines: readonly TurnLine[],
  c: TurnConversation | null,
  now: number,
  graceMs = 6000
): { states: Map<number, MessageState>; said: Set<number> } {
  const states = new Map<number, MessageState>();
  const said = new Set<number>();
  let open: TurnLine[] = [];
  for (const l of lines) {
    if (l.role === 'user') open.push(l);
    else if (l.role === 'assistant' && open.length > 0) {
      for (const u of open) states.set(u.n, { kind: 'answered' });
      open = [];
    } else if (l.role === 'error' && open.length > 0) {
      const failure = failureOf(l.text);
      // The core's own reading of when it resets, over the agent's words.
      if (failure.kind === 'out-of-usage' && c?.outOfUsage) failure.words = outOfUsageWords(c.outOfUsage, now);
      for (const u of open) states.set(u.n, { kind: 'failed', failure });
      said.add(l.n);
      open = [];
    }
  }
  for (const u of open) states.set(u.n, pending(u, c, now, graceMs));
  return { states, said };
}

function pending(u: TurnLine, c: TurnConversation | null, now: number, graceMs: number): MessageState {
  if (c?.signedOut) return { kind: 'failed', failure: failureOf('not logged in') };
  if (c?.outOfUsage) return { kind: 'failed', failure: { kind: 'out-of-usage', words: outOfUsageWords(c.outOfUsage, now) } };
  if (c?.state === 'thinking' || c?.state === 'waiting') {
    if (u.delivered === false) return { kind: 'queued' };
    return c.state === 'waiting' ? { kind: 'waiting', gate: c.waitingOn ?? null } : { kind: 'thinking' };
  }
  return now - u.atMs < graceMs ? { kind: 'sent' } : { kind: 'unanswered' };
}

/** How "Try again" goes: a line no turn took starts one (`overseer.retry`),
 *  as does any while the agent is out of usage (its session resumes where it
 *  stopped); one a turn already took is said again. */
export const retryHow = (l: Pick<TurnLine, 'delivered'>, c?: Pick<TurnConversation, 'outOfUsage'> | null): 'retry' | 'say' =>
  l.delivered === false || c?.outOfUsage ? 'retry' : 'say';

/** The Overseer's first words after each message of yours, by entry key. */
export function firstWords(list: readonly { key: string; kind: string }[]): ReadonlySet<string> {
  const out = new Set<string>();
  let said = false;
  for (const e of list) {
    if (e.kind === 'you') said = false;
    else if (e.kind === 'says' && !said) {
      said = true;
      out.add(e.key);
    }
  }
  return out;
}
