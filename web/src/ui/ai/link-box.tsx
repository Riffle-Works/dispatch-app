// Linking to things from a `PromptBar`: `@` opens a list to pick from, and what
// is picked reads as its name in the box while the message carries the link.
import { type KeyboardEvent, type ReactNode, type RefObject, useId, useLayoutEffect, useRef, useState } from 'react';

import { fold, insert, linkTo, type Mark, put, retyped, searchAt, unfold } from '@/lib/links';

import { cn } from '../lib/utils';
import { Popover, PopoverContent } from '../popover';

/** One thing the list offers. `words` is what the message calls it. */
export type PromptBarLink = {
  href: string;
  words: string;
  title: string;
  icon: ReactNode;
  /** Its key, before the title. */
  code?: string | null;
  /** Where it is, after the title. */
  where?: string;
};

/** The box of a message that can hold links. `value` is the message as sent;
 *  `find` lists what the words after an `@` name, and without it nothing links. */
export function useLinkBox(
  ref: RefObject<HTMLTextAreaElement | null>,
  value: string,
  onChange: (value: string) => void,
  find?: (query: string) => PromptBarLink[]
) {
  const listId = useId();
  const box = find ? unfold(value) : { text: value, marks: [] as Mark[] };
  const [caret, setCaret] = useState(0);
  const [pick, setPick] = useState(0);
  // The `@` whose list Esc closed stays an `@`, until it is gone.
  const [shut, setShut] = useState<number | null>(null);
  const goTo = useRef<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (goTo.current === null || !el) return;
    el.focus();
    el.setSelectionRange(goTo.current, goTo.current);
    setCaret(goTo.current);
    goTo.current = null;
  });

  const at = find && value !== '' ? searchAt(box, Math.min(caret, box.text.length)) : null;
  const options = at && at.start !== shut && find ? find(at.query) : [];
  const chosen = Math.min(pick, options.length - 1);

  const type = (text: string, now: number) => {
    setCaret(now);
    setPick(0);
    if (!find) return onChange(text);
    const next = retyped(box, text, now);
    if (searchAt(next, now)?.start !== shut) setShut(null);
    onChange(fold(next));
  };
  const track = (el: HTMLTextAreaElement) => {
    if (el.selectionStart === caret) return;
    setCaret(el.selectionStart);
    setPick(0);
  };
  const choose = (o: PromptBarLink) => {
    if (!at) return;
    const linked = put(box, at.start, caret, o.words, o.href);
    const spaced = /^\s/.test(linked.text.slice(linked.caret)) ? linked : put(linked, linked.caret, linked.caret, ' ');
    goTo.current = linked.caret + 1;
    onChange(fold(spaced));
  };
  /** Types an `@` at the caret, for the button that opens the list. */
  const start = () => {
    const el = ref.current;
    if (!el) return;
    const from = el.selectionStart;
    const gap = from > 0 && !/[\s(]/.test(box.text[from - 1]) ? ' @' : '@';
    const next = put(box, from, el.selectionEnd, gap);
    setShut(null);
    setPick(0);
    goTo.current = next.caret;
    onChange(fold(next));
  };

  /** Whether the key was the list's, or took a whole link away. */
  const key = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    // Enter that ends a word being composed (Japanese, Chinese) picks nothing.
    if (e.nativeEvent.isComposing) return false;
    if (options.length > 0) {
      const step = { ArrowDown: 1, ArrowUp: options.length - 1 }[e.key];
      if (step !== undefined) setPick((chosen + step) % options.length);
      else if (e.key === 'Enter' || e.key === 'Tab') choose(options[chosen]);
      else if (e.key === 'Escape') {
        setShut(at!.start);
        e.stopPropagation();
      } else return false;
      e.preventDefault();
      return true;
    }
    const el = e.currentTarget;
    if ((e.key !== 'Backspace' && e.key !== 'Delete') || el.selectionStart !== el.selectionEnd) return false;
    const m = box.marks.find((k) => (e.key === 'Backspace' ? k.end : k.start) === el.selectionStart);
    if (!m) return false;
    e.preventDefault();
    goTo.current = m.start;
    onChange(fold(put(box, m.start, m.end, '')));
    return true;
  };

  /** Puts a message in at the caret, its links and all. */
  const paste = (el: HTMLTextAreaElement, message: string) => {
    const next = insert(box, el.selectionStart, el.selectionEnd, message);
    goTo.current = next.caret;
    onChange(fold(next));
  };

  /** Puts a message after what is written, on a line of its own, and the
   *  caret after it. */
  const add = (message: string) => {
    const next = value.trim() === '' ? message : `${value.trimEnd()}\n${message}`;
    goTo.current = (find ? unfold(next).text : next).length;
    onChange(next);
  };

  /** Copied words keep their links, for another message. */
  const copied = (el: HTMLTextAreaElement): string | null => {
    const [from, to] = [el.selectionStart, el.selectionEnd];
    const inside = box.marks.filter((m) => m.start >= from && m.end <= to);
    if (inside.length === 0) return null;
    let out = '';
    let at = from;
    for (const m of inside) {
      out += box.text.slice(at, m.start) + linkTo(box.text.slice(m.start, m.end), m.href);
      at = m.end;
    }
    return out + box.text.slice(at, to);
  };

  const optionId = (i: number) => `${listId}-${i}`;
  return {
    text: box.text,
    marks: box.marks,
    type,
    track,
    key,
    start,
    copied,
    paste,
    add,
    completion: options.length > 0 ? { listId, activeOptionId: optionId(chosen) } : undefined,
    list: (
      <Popover open={options.length > 0}>
        <PopoverContent
          anchor={ref}
          side="top"
          align="start"
          initialFocus={false}
          finalFocus={false}
          id={listId}
          role="listbox"
          aria-label="Link to"
          className="w-[min(420px,calc(100vw-2rem))] p-1"
        >
          {options.map((o, i) => (
            <button
              key={o.href}
              id={optionId(i)}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={i === chosen}
              // The caret stays in the box.
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => i !== chosen && setPick(i)}
              onClick={() => choose(o)}
              className={cn(
                'rounded-control flex h-8 w-full items-center gap-2 px-2 text-left text-[13px]',
                i === chosen && 'bg-surface-hover'
              )}
            >
              <span className="flex size-4 shrink-0 items-center justify-center">{o.icon}</span>
              {o.code && <span className="text-muted-foreground font-book shrink-0 text-[12px] tabular-nums">{o.code}</span>}
              <span className="min-w-0 flex-1 truncate">{o.title}</span>
              {o.where && <span className="text-muted-foreground font-book max-w-[40%] shrink-0 truncate text-[12px]">{o.where}</span>}
            </button>
          ))}
        </PopoverContent>
      </Popover>
    ),
  };
}

/** The box's links, tinted behind the words: the same text in the same place,
 *  seen only where a link is. */
export function LinkMarks({ text, marks, innerRef }: { text: string; marks: Mark[]; innerRef: RefObject<HTMLDivElement | null> }) {
  if (marks.length === 0) return null;
  const out: ReactNode[] = [];
  let from = 0;
  for (const m of marks) {
    out.push(text.slice(from, m.start));
    out.push(
      <mark key={m.start} className="bg-primary/15 rounded-[4px] box-decoration-clone text-transparent">
        {text.slice(m.start, m.end)}
      </mark>
    );
    from = m.end;
  }
  return (
    <div
      ref={innerRef}
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden px-1 py-[5px] text-[13px] leading-[18px] [overflow-wrap:anywhere] whitespace-pre-wrap text-transparent"
    >
      {out}
      {text.slice(from)}
      {/* A last empty line has its height in a text box too. */}
      {'\u200b'}
    </div>
  );
}
