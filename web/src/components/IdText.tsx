// Agent text with ids swapped for names (`lib/ids.ts`): markdown draws each
// known id as a small chip that opens it (a task in the modal, a run in its
// panel); plain text reads it as its name. The id stays in the hover. A link
// someone made (`lib/links.ts`) is the same chip, by what it is called now.
import { BoxIcon, DiamondIcon, TargetIcon } from 'lucide-react';
import { Fragment, memo, type ReactNode, useEffect, useMemo, useState } from 'react';

import { ProjectMark } from '@/components/project-color';
import { StatusGlyph } from '@/components/task-glyphs';
import { call, type Project, type Run, type Snapshot, type Task, useCore } from '@/core/store';
import { type Known, knownAt, linkIds, type Lookup, lookupOf, nameIds, sharedLookup, splitter, targetOf, textWith } from '@/lib/ids';
import { type ItemKind, parts } from '@/lib/links';
import { cn } from '@/lib/utils';
import type { Session } from '@/panels/sessions/model';
import { show } from '@/shell/nav';
import { openTaskModal } from '@/shell/task-modal';

import { Markdown } from './Markdown';
import { useTaskState, WorkGlyph } from './WorkGlyph';
import { WORK } from './work-state';

const lookupIn = sharedLookup();
const none: never[] = [];
const lookupNow = ({ lists }: Snapshot) =>
  lookupIn({
    tasks: (lists.tasks ?? none) as Task[],
    runs: (lists.runs ?? none) as Run[],
    projects: (lists.projects ?? none) as Project[],
    sessions: (lists.sessions ?? none) as Session[],
  });

/** `text` with its known ids swapped, kept current: every text reads one
 *  lookup, and only those whose words come out different render again. */
function useIdText(text: string, swap: (text: string, lookup: Lookup) => string): string {
  const read = useMemo(() => textWith(text, swap), [text, swap]);
  return useCore((s) => read(lookupNow(s)));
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

/** The mark of each thing a message links to. */
export function ItemGlyph({ kind, status, project, className }: { kind: ItemKind | 'repo'; status?: string; project: string; className?: string }) {
  const c = cn('size-3 shrink-0', className);
  if (kind === 'task') return <StatusGlyph status={status || 'backlog'} className={c} />;
  if (kind === 'repo') return <ProjectMark id={project} className={className} />;
  const Icon = { initiative: TargetIcon, project: BoxIcon, milestone: DiamondIcon }[kind];
  return <Icon role="img" aria-label={kind[0].toUpperCase() + kind.slice(1)} className={cn('text-muted-foreground', c)} />;
}

// Tasks asked of the core because no list has them: one that moved to another
// project is followed there; one deleted, or a teammate's own, is not found.
const asked = new Map<string, Promise<Known | null>>();
function ask(project: string, id: string): Promise<Known | null> {
  const at = `${project}/${id}`;
  let found = asked.get(at);
  if (!found) {
    found = call('task.get', { project, id }).then(
      (t) => lookupOf({ tasks: [t], runs: [], projects: [], sessions: [] }).get(t.id) ?? null,
      () => {
        // Asked again the next time it is drawn: the core may only have been away.
        asked.delete(at);
        return null;
      }
    );
    asked.set(at, found);
  }
  return found;
}

/** What `href` names now; `null` when there is no such thing here, and
 *  `undefined` until that is known. */
function useKnown(href: string): Known | null | undefined {
  const known = useCore((s) => knownAt(href, lookupNow(s)));
  const loaded = useCore((s) => s.lists.tasks !== undefined);
  const [found, setFound] = useState<{ href: string; known: Known | null }>();
  const missing = loaded && known === undefined;
  useEffect(() => {
    if (!missing) return;
    let live = true;
    const t = targetOf(href);
    void (t?.kind === 'task' ? ask(t.project, t.id) : Promise.resolve(null)).then(
      (k) => live && setFound({ href, known: k })
    );
    return () => {
      live = false;
    };
  }, [missing, href]);
  return known ?? (missing && found?.href === href ? found.known : undefined);
}

/** A link as a chip that opens the thing it names, by its name now; one that
 *  is gone keeps the words it was written with, and opens nothing. A task's
 *  says what its work is doing, by glyph and colour. */
function LinkChip({ href, words, id }: { href: string; words: ReactNode; id?: string }) {
  const k = useKnown(href);
  // A key an agent wrote stays a key: the title often follows it.
  const said = k ? (id !== undefined && id === k.key ? id : k.label) : words;
  const at = k ? targetOf(k.href) : null;
  const state = useTaskState(at?.kind === 'task' ? at.id : null);
  const kind = k?.item ?? (k?.kind === 'project' ? 'repo' : undefined);
  return (
    <button
      type="button"
      disabled={!k}
      data-state={state ?? undefined}
      title={k === null ? 'Not available' : [k?.title ?? id, state && WORK[state].says].filter(Boolean).join(' · ')}
      onClick={() => k && openHref(k.href)}
      className={cn(
        'rounded-pill mx-px inline-flex max-w-full items-baseline gap-1 border-[0.5px] px-1.5 align-baseline text-[12px] leading-[18px] font-medium',
        state ? WORK[state].chip : 'border-border-chip',
        k ? !state && 'bg-surface-quaternary hover:bg-surface-active' : 'text-muted-foreground',
        k === null && 'border-dashed'
      )}
    >
      {state ? (
        <>
          <WorkGlyph state={state} className="size-3 self-center" />
          <span className="sr-only">{WORK[state].says}: </span>
        </>
      ) : (
        k && kind && <ItemGlyph kind={kind} status={k.status} project={at?.id ?? ''} className="self-center" />
      )}
      <span className="truncate">{said}</span>
    </button>
  );
}

/** A `dispatch:` link as a chip; other links render as links. */
export function idChip(href: string | undefined, children: ReactNode, title?: string): ReactNode | undefined {
  return href?.startsWith('dispatch:') ? <LinkChip href={href} words={children} id={title} /> : undefined;
}

/** `text` with its known ids as links. */
export const useLinked = (text: string) => useIdText(text, linkIds);

/** Markdown from an agent, its known ids as chips. */
export const IdMarkdown = memo(function IdMarkdown({ content, className }: { content: string; className?: string }) {
  const read = useMemo(() => splitter(content), [content]);
  const split = useCore((s) => read(lookupNow(s)));
  return <Markdown content={content} className={className} link={idChip} split={split} />;
});

/** Text as typed, its links and known ids as chips. */
export const LinkedText = memo(function LinkedText({ text }: { text: string }) {
  return parts(useIdText(text, linkIds)).map((p, i) =>
    typeof p === 'string' ? (
      <Fragment key={i}>{p}</Fragment>
    ) : (
      <LinkChip key={i} href={p.href} words={p.words} id={p.id} />
    )
  );
});

/** A plain line from an agent, its known ids read as names. */
export const useNamed = (text: string) => useIdText(text, nameIds);
