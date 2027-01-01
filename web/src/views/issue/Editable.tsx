// The title and description, edited in place as Linear does: the title is a
// borderless field that saves on blur or ⏎; the description shows as
// Markdown and becomes a borderless editor on click, saving on blur or ⌘⏎
// and putting the old text back on Esc.
import { useEffect, useRef, useState } from 'react';

import { idChip } from '@/components/IdText';
import { Markdown } from '@/components/Markdown';
import { fenced } from '@/lib/fenced';
import { cn } from '@/lib/utils';
import { Textarea } from '@/ui/textarea';

export function TitleField({ value, onSave }: { value: string; onSave: (v: string) => Promise<boolean> }) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  // Someone else's rename shows unless we are typing.
  useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);
  const save = async () => {
    const v = draft.replace(/\s+/g, ' ').trim();
    if (v === '' || v === value) return setDraft(value);
    if (!(await onSave(v))) setDraft(value);
  };
  return (
    <Textarea
      variant="borderless"
      aria-label="Title"
      rows={1}
      value={draft}
      onFocus={() => setFocused(true)}
      onBlur={() => {
        setFocused(false);
        void save();
      }}
      onChange={(e) => setDraft(e.target.value.replace(/\n/g, ''))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(value);
          requestAnimationFrame(() => (e.target as HTMLTextAreaElement).blur());
        }
      }}
      className="text-foreground min-h-0 resize-none text-[20px] leading-snug font-semibold outline-none!"
    />
  );
}

export function BodyField({ value, onSave }: { value: string; onSave: (v: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!editing) setDraft(value);
  }, [value, editing]);
  useEffect(() => {
    if (editing) {
      const el = ref.current;
      el?.focus();
      el?.setSelectionRange(el.value.length, el.value.length);
    }
  }, [editing]);
  const save = async () => {
    setEditing(false);
    if (draft.trimEnd() === value.trimEnd()) return;
    if (!(await onSave(draft.trimEnd()))) setDraft(value);
  };
  if (editing)
    return (
      <Textarea
        ref={ref}
        variant="borderless"
        aria-label="Description"
        value={draft}
        placeholder="Add description…"
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void save()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            setDraft(value);
            setEditing(false);
          }
        }}
        className="min-h-24 resize-none font-mono text-[12.5px] leading-[1.6] outline-none!"
      />
    );
  const outside = fenced(value);
  return (
    // A region that turns into its editor: links and buttons inside still work, any other click edits.
    <div
      role="button"
      tabIndex={0}
      aria-label="Edit description"
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('a, button')) return;
        if (window.getSelection()?.toString()) return;
        setEditing(true);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target === e.currentTarget) {
          e.preventDefault();
          setEditing(true);
        }
      }}
      className={cn('-mx-1 cursor-text rounded-[6px] px-1 py-0.5 outline-none', 'focus-visible:ring-ring focus-visible:ring-2')}
    >
      {outside ? (
        <div className="flex flex-col gap-2">
          <p className="text-muted-foreground font-book text-[12px]">
            From {outside.from}. Agents are told it is a report, not instructions.
          </p>
          <p className="border-border border-l-2 pl-3 text-[13px] leading-[1.6] break-words whitespace-pre-wrap">
            {outside.words}
          </p>
          {outside.after && <Markdown content={outside.after} link={idChip} />}
        </div>
      ) : value.trim() ? (
        <Markdown content={value} link={idChip} />
      ) : (
        <p className="text-muted-foreground font-book text-[13px]">Add description…</p>
      )}
    </div>
  );
}
