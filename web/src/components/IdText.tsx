// Agent text with ids swapped for names (`lib/ids.ts`): markdown draws each
// known id as a small chip that opens it (a task in the modal, a run in its
// panel); plain text reads it as its name. The id stays in the hover.
import { memo, type ReactNode, useMemo } from 'react';

import { useList, useProjects, useRuns, useTasks } from '@/core/store';
import { idParts, lookupOf, type Lookup, nameIds, targetOf } from '@/lib/ids';
import type { Session } from '@/panels/sessions/model';
import { show } from '@/shell/nav';
import { openTaskModal } from '@/shell/task-modal';

import { Markdown } from './Markdown';

/** Every id the app's lists know, with its name and where it opens. */
export function useIdLookup(): Lookup {
  const tasks = useTasks();
  const runs = useRuns();
  const projects = useProjects();
  const sessions = useList<Session>('sessions');
  return useMemo(() => lookupOf({ tasks, runs, projects, sessions }), [tasks, runs, projects, sessions]);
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

/** A `dispatch:` link as a chip; other links render as links. */
function idChip(href: string | undefined, children: ReactNode, title?: string): ReactNode | undefined {
  if (!href?.startsWith('dispatch:')) return undefined;
  return (
    <button
      type="button"
      title={title ? `${title} · click to open` : undefined}
      onClick={() => openHref(href)}
      className="bg-surface-quaternary border-border-chip hover:bg-surface-active rounded-pill mx-px inline-flex max-w-full items-baseline border-[0.5px] px-1.5 align-baseline text-[12px] leading-[18px] font-medium"
    >
      <span className="truncate">{children}</span>
    </button>
  );
}

/** Markdown from an agent, its known ids as chips. */
export const IdMarkdown = memo(function IdMarkdown({ content, className }: { content: string; className?: string }) {
  const lookup = useIdLookup();
  const split = useMemo(() => (text: string) => idParts(text, lookup), [lookup]);
  return <Markdown content={content} className={className} link={idChip} split={split} />;
});

/** A plain line from an agent, its known ids read as names. */
export function useNamedIds(): (text: string) => string {
  const lookup = useIdLookup();
  return useMemo(() => (text: string) => nameIds(text, lookup), [lookup]);
}
