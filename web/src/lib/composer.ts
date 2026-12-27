// The message box of a page that shows one agent at a time (a run, a
// session): what is typed, whether it is on its way, and what came of it, kept
// per agent. Words typed for one agent are never in another's box, and a send
// that finishes after you moved on reports where it was sent from.
import { useCallback, useEffect, useState } from 'react';

export type Said = { ok: boolean; text: string };
export type Box = { draft: string; sending: boolean; said: Said | null };
export type Boxes = Readonly<Record<string, Box>>;

const EMPTY: Box = { draft: '', sending: false, said: null };

export const boxOf = (boxes: Boxes, key: string): Box => (Object.hasOwn(boxes, key) ? boxes[key] : EMPTY);
const put = (boxes: Boxes, key: string, change: Partial<Box>): Boxes => ({ ...boxes, [key]: { ...boxOf(boxes, key), ...change } });

export const typed = (boxes: Boxes, key: string, draft: string) => put(boxes, key, { draft });
export const says = (boxes: Boxes, key: string, said: Said | null) => put(boxes, key, { said });
/** On its way: the box empties, and takes nothing more until it lands. */
export const started = (boxes: Boxes, key: string) => put(boxes, key, { draft: '', sending: true });
export const delivered = (boxes: Boxes, key: string, said: Said | null) => put(boxes, key, { sending: false, said });
/** Not sent: the words go back into the box they came from. */
export const refused = (boxes: Boxes, key: string, text: string, why: string) =>
  put(boxes, key, { draft: text, sending: false, said: { ok: false, text: why } });
/** Leaving a page: its `Sent.` is old news on return; a failure is not. */
export const left = (boxes: Boxes, key: string) => (boxOf(boxes, key).said?.ok ? says(boxes, key, null) : boxes);

/** The box of the agent named `key`. `send` delivers what is typed; `deliver`
 *  answers what to say after, and throws when it was not sent. */
export function useComposer(key: string | undefined) {
  const [boxes, setBoxes] = useState<Boxes>({});
  const at = key ?? '';
  const box = boxOf(boxes, at);
  useEffect(() => () => setBoxes((b) => left(b, at)), [at]);
  const setDraft = useCallback((draft: string) => setBoxes((b) => typed(b, at, draft)), [at]);
  const setSaid = useCallback((said: Said | null) => setBoxes((b) => says(b, at, said)), [at]);
  const send = async (deliver: (text: string) => Promise<Said | null>, whyNot: (e: unknown) => string = String) => {
    const text = box.draft.trim();
    if (text === '' || box.sending || at === '') return;
    setBoxes((b) => started(b, at));
    try {
      const said = await deliver(text);
      setBoxes((b) => delivered(b, at, said));
    } catch (e) {
      setBoxes((b) => refused(b, at, text, whyNot(e)));
    }
  };
  return { ...box, setDraft, setSaid, send };
}
