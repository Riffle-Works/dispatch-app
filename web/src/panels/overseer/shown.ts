// Which conversation the Overseer panel shows. The mirror follows the latest
// open one; the person may pick another (a project's, or an ended one from
// history), which this reads itself and keeps current from core events. `new`
// is an empty chat for a scope: the first thing said opens it there.
import { useCallback, useEffect, useState } from 'react';

import { call, type Conversation, type Line, useCoreEvent, useOverseer } from '@/core/store';

import { nextTyping, type Typing } from './typing';

/** A conversation the person picked, or a fresh one about `project`. */
export type Pick = { id: string } | { new: true; project: string | null } | null;

const KEY = 'overseer.shown';
const saved = (): Pick => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null') as Pick;
  } catch {
    return null;
  }
};

/** The conversation shown and its lines; `choose` switches it. */
export function useShown() {
  const o = useOverseer();
  const [pick, setPick] = useState<Pick>(saved);
  const [other, setOther] = useState<{ conversation: Conversation; lines: Line[] } | null>(null);
  const [typing, setTyping] = useState<Typing>({});
  const choose = useCallback((p: Pick) => {
    setPick(p);
    try {
      localStorage.setItem(KEY, JSON.stringify(p));
    } catch {}
  }, []);
  const mirrorId = o.conversation?.id ?? null;
  const pickedId = pick && 'id' in pick ? pick.id : null;
  const own = pickedId !== null && pickedId !== mirrorId;

  useEffect(() => {
    if (!own) return setOther(null);
    let live = true;
    call('overseer.conversation', { conversation: pickedId } as never)
      .then((t) => live && setOther(t as { conversation: Conversation; lines: Line[] }))
      .catch(() => live && choose(null));
    return () => {
      live = false;
    };
  }, [pickedId, own, choose]);

  // Every conversation's, so switching to one mid-reply shows it too. A core
  // that never sends `overseer.typing` leaves this empty.
  useCoreEvent(['overseer.typing', 'overseer.line', 'overseer.changed'], (e) =>
    setTyping((t) => nextTyping(t, e))
  );

  useCoreEvent(['overseer.line', 'overseer.changed'], (e) => {
    if (!own) return;
    const p = e.params as { conversation?: unknown; line?: Line };
    if (e.kind === 'overseer.line' && p.conversation === pickedId && p.line) {
      const line = p.line;
      setOther((x) => (x && !x.lines.some((l) => l.n >= line.n) ? { ...x, lines: [...x.lines, line] } : x));
    } else if (
      e.kind === 'overseer.changed' &&
      (p.conversation as Conversation | undefined)?.id === pickedId
    ) {
      setOther((x) => (x ? { ...x, conversation: p.conversation as Conversation } : x));
    }
  });

  if (pick && 'new' in pick)
    return { conversation: null, lines: [] as Line[], typing: '', scope: pick.project, pick, choose };
  if (own) {
    return {
      conversation: other?.conversation ?? null,
      lines: other?.lines ?? [],
      typing: other ? (typing[other.conversation.id] ?? '') : '',
      scope: (other?.conversation as { project?: string | null } | undefined)?.project ?? null,
      pick,
      choose,
    };
  }
  const c = o.conversation;
  return {
    conversation: c,
    lines: o.lines,
    typing: c ? (typing[c.id] ?? '') : '',
    scope: (c as { project?: string | null } | null)?.project ?? null,
    pick,
    choose,
  };
}
