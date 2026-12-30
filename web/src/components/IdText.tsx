// Agent text with ids swapped for names (`lib/ids.ts`): markdown draws each
// known id as a small chip that opens it (a task in the modal, a run in its
// panel); plain text reads it as its name. The id stays in the hover.
import { memo, type ReactNode, useMemo } from 'react';

import { type Project, type Run, type Task, useCore } from '@/core/store';
import { linkIds, type Lookup, nameIds, sharedLookup, targetOf, textWith } from '@/lib/ids';
import { cn } from '@/lib/utils';
import type { Session } from '@/panels/sessions/model';
import { show } from '@/shell/nav';
import { openTaskModal } from '@/shell/task-modal';

import { Markdown } from './Markdown';
import { useTaskState, WorkGlyph } from './WorkGlyph';
import { WORK } from './work-state';

const lookupIn = sharedLookup();
const none: never[] = [];

/** `text` with its known ids swapped, kept current: every text reads one
 *  lookup, and only those whose words come out different render again. */
function useIdText(text: string, swap: (text: string, lookup: Lookup) => string): string {
  const read = useMemo(() => textWith(text, swap), [text, swap]);
  return useCore(({ lists }) =>
    read(
      lookupIn({
        tasks: (lists.tasks ?? none) as Task[],
        runs: (lists.runs ?? none) as Run[],
        projects: (lists.projects ?? none) as Project[],
        sessions: (lists.sessions ?? none) as Session[],
      })
    )
  );
}

/** Opens what a `dispatch:` link names. */
function openHref(href: string) {
  const t = targetOf(href);
  if (!t) return;
  if (t.kind === 'task') openTaskModal(t.project, t.id);
  else if (t.kind === 'run') show('run', { run: t.id });
  else if (t.kind === 'project') show('issues', { project: t.id });
  else show('session', { session: t.id });
}

/** A chip that opens what it names. A task's says what its work is doing, by glyph and colour. */
function IdChip({ href, title, children }: { href: string; title?: string; children: ReactNode }) {
  const t = targetOf(href);
  const state = useTaskState(t?.kind === 'task' ? t.id : null);
  return (
    <button
      type="button"
      data-state={state ?? undefined}
      title={[title, state && WORK[state].says, 'click to open'].filter(Boolean).join(' · ')}
      onClick={() => openHref(href)}
      className={cn(
        'rounded-pill mx-px inline-flex max-w-full items-baseline gap-1 border-[0.5px] px-1.5 align-baseline text-[12px] leading-[18px] font-medium',
        state ? WORK[state].chip : 'bg-surface-quaternary border-border-chip hover:bg-surface-active'
      )}
    >
      {state && (
        <>
          <WorkGlyph state={state} className="size-3 self-center" />
          <span className="sr-only">{WORK[state].says}: </span>
        </>
      )}
      <span className="truncate">{children}</span>
    </button>
  );
}

/** A `dispatch:` link as a chip; other links render as links. */
function idChip(href: string | undefined, children: ReactNode, title?: string): ReactNode | undefined {
  if (!href?.startsWith('dispatch:')) return undefined;
  return (
    <IdChip href={href} title={title}>
      {children}
    </IdChip>
  );
}

/** Markdown from an agent, its known ids as chips. */
export const IdMarkdown = memo(function IdMarkdown({ content, className }: { content: string; className?: string }) {
  return <Markdown content={useIdText(content, linkIds)} className={className} link={idChip} />;
});

/** A plain line from an agent, its known ids read as names. */
export const useNamed = (text: string) => useIdText(text, nameIds);
