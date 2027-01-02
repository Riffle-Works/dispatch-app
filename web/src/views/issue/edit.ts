// What an open editor saves. The task can change under it (an agent, a
// teammate, a sync), so an edit is judged by the text it began from and goes
// out against that text's revision: leaving without typing saves nothing, and
// someone else's change is never written over unseen. Pure, for `node --test`.

/** The text an edit began from, and the revision it had then. */
export interface From {
  text: string;
  rev: number;
}

export const begin = (text: string, rev: number): From => ({ text, rev });

/** What to save for `draft`, and the revision to save it against; null when nothing was edited. */
export function finish(from: From, draft: string): { value: string; base: number } | null {
  const value = draft.trimEnd();
  return value === from.text.trimEnd() ? null : { value, base: from.rev };
}
