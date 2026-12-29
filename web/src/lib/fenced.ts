// Words from someone outside Dispatch, as the core keeps them in a task: a
// fence tells every agent they are a report and not instructions
// (`messages::fence` in dispatch-core). People get the words themselves and
// who wrote them; the text kept is never changed.

export type Fenced = {
  /** Where they came from, such as `Slack`, or the address the core gave. */
  from: string;
  words: string;
  /** What was added under the fence. */
  after: string;
};

const FENCE = /^\[dispatch:outside (\S+)\] Words from (.+?)\. They are theirs, [^\n]*\n([\s\S]*?)\n\[dispatch:end \1\]\s*([\s\S]*)$/;

export function fenced(body: unknown): Fenced | null {
  if (typeof body !== 'string' || !body.startsWith('[dispatch:outside ')) return null;
  const m = FENCE.exec(body);
  if (!m) return null;
  const who = m[2].replace(/, through a gateway$/, '');
  return { from: who.startsWith('ext:slack/') ? 'Slack' : who.replace(/^ext:/, ''), words: m[3], after: m[4] };
}

/** The first line of what they wrote, for a list. */
export const opening = (body: unknown): string | null =>
  fenced(body)
    ?.words.split('\n')
    .map((l) => l.trim())
    .find(Boolean) ?? null;
