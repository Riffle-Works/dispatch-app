// Main and project Overseers talking: Main's `overseer_ask` leaves an `ask`
// line in both conversations, and the project's reply comes back to Main as
// an `answer` line. Each exchange shows as one compact entry.

/** The line fields this reads (the core's `Line` and its `refs`). */
export type AskLine = {
  n: number;
  role: string;
  text: string;
  atMs: number;
  refs?: { project?: string | null; conversation?: string | null; line?: number | null } | null;
};

/** One exchange: in Main, what it asked a project and the reply once it came;
 *  in a project's conversation, what Main asked of it. */
export type Exchange = {
  key: string;
  /** `to`: Main asking (shown in Main). `from`: asked by Main (in a project). */
  side: 'to' | 'from';
  project: string | null;
  /** The other side's conversation. */
  conversation: string | null;
  text: string;
  reply: string | null;
  at: number;
};

/** The exchange an `ask` line starts, or null for any other line. `main` is
 *  whether the conversation shown is Main's (about no project). */
export function exchangeOf(l: AskLine, main: boolean): Exchange | null {
  if (l.role !== 'ask') return null;
  return {
    key: `l-${l.n}`,
    side: main ? 'to' : 'from',
    project: l.refs?.project ?? null,
    conversation: l.refs?.conversation ?? null,
    text: l.text,
    reply: null,
    at: l.atMs,
  };
}

/** Fold an `answer` line into the exchange it answers (same conversation; the
 *  latest without a reply). Answers whether it found one. */
export function foldAnswer(open: Exchange[], l: AskLine): boolean {
  const c = l.refs?.conversation ?? null;
  const e = [...open].reverse().find((x) => x.side === 'to' && x.conversation === c && x.reply === null);
  if (!e) return false;
  e.reply = l.text;
  return true;
}
