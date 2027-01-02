// A task's page body, shared by the full task page (`Panel.tsx`) and the task
// modal (`shell/TaskModal.tsx`): the issue view (every field edits in place)
// with what it waits on you for above its title, answered there, and the
// task's runs and the mail about it above its activity.
import { notDoneLabel } from '@/lib/completion';
import { ArrowUpRightIcon, HourglassIcon, MailIcon } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useState } from 'react';

import { AskCard } from '@/components/AskCard';
import { isAsk } from '@/components/asks';
import { Empty } from '@/components/Empty';
import { IdMarkdown } from '@/components/IdText';
import { needsOf, whyOf } from '@/components/needs';
import { RunStateGlyph, runStateLabel } from '@/components/run-glyphs';
import { TryAgain } from '@/components/usage';
import { WaitingCard } from '@/components/WaitingCard';
import { call, type Item, type Run, useCoreEvent, useOverseer, useProjects, useRuns } from '@/core/store';
import { useDebounced } from '@/lib/debounce';
import { isOutOfUsage, outOfUsageWords } from '@/lib/usage';
import { show } from '@/shell/nav';
import { closeTaskModal, openTaskModal } from '@/shell/task-modal';
import { RowCell } from '@/ui/ai/columns';
import { ListRow } from '@/ui/ai/list-row';
import { Button } from '@/ui/button';
import { type IssueActions, type IssueData, IssueView } from '@/views/issue';

import { mentions } from './mail';
import { ago, title, when, who } from './words';

type Mail = { id: string; from: string; kind: string; body: string; createdAtMs: number };

/** Mail that mentions the task. The snapshot has no mail: read once, again
 *  once a burst of `message.` events settles. */
function useMail(id: string | undefined) {
  const [mail, setMail] = useState<{ for: string; items: Mail[]; error?: string } | null>(null);
  const [tick, setTick] = useState(0);
  const reread = useDebounced(() => setTick((n) => n + 1), 150, 1000);
  useCoreEvent(['message.'], () => reread.schedule());
  useEffect(() => {
    if (!id) return;
    let live = true;
    call('message.inbox', { limit: 200 })
      .then((inbox) => {
        if (!live) return;
        const items = inbox.items.filter((m) => mentions(m, id)).map((m) => m.message as Mail);
        setMail({ for: id, items });
      })
      .catch((e) => live && setMail({ for: id, items: [], error: `The mail could not be read: ${e}` }));
    return () => {
      live = false;
    };
  }, [id, tick]);
  // Last data while reading again; nothing from another task.
  return mail?.for === id ? mail : null;
}

function Section({ title, count, children }: { title: string; count?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-5 flex flex-col">
      <h3 className="text-muted-foreground flex h-7 items-center gap-1.5 text-[12px] font-medium">
        {title}
        {count !== undefined && <span className="font-book tabular-nums">{count}</span>}
      </h3>
      {children}
    </section>
  );
}

const KIND: Record<string, string> = { project: 'Project', milestone: 'Milestone', initiative: 'Initiative' };

/** Project › parent › key, each a link. `inModal` keeps the parent in the modal. */
export function TaskCrumbs({ data, inModal }: { data: IssueData; inModal?: boolean }) {
  const projects = useProjects();
  const t = data.task;
  const project = projects.find((p) => p.id === t.project);
  const parent = data.parent;
  return (
    <nav aria-label="Where" className="text-muted-foreground flex min-w-0 items-center gap-1 pl-1">
      <button
        type="button"
        className="hover:text-foreground truncate font-medium"
        onClick={() => show('issues', { project: t.project })}
      >
        {project?.name || 'Project'}
      </button>
      {parent && (
        <>
          <span aria-hidden>›</span>
          <button
            type="button"
            className="hover:text-foreground max-w-[200px] truncate"
            onClick={() =>
              inModal ? openTaskModal(t.project, parent.id) : show('task', { project: t.project, id: parent.id })
            }
          >
            {title(parent)}
          </button>
        </>
      )}
      <span aria-hidden>›</span>
      <span className="text-foreground font-book truncate tabular-nums">
        {t.key || KIND[data.kind] || 'Task'}
      </span>
    </nav>
  );
}

function OpenRun({ run }: { run: string }) {
  return (
    <Button
      size="xs"
      variant="ghost"
      onClick={() => {
        closeTaskModal();
        show('run', { run });
      }}
    >
      <ArrowUpRightIcon />
      Open run
    </Button>
  );
}

/** What the task waits on you for, with its answers: the first thing on its
 *  page. It takes the focus when the task opens, not its first button, so the
 *  Enter that opened the task never answers it; a question's box takes it
 *  itself, to type straight away. */
function NeedsYou({ items, runs }: { items: readonly Item[]; runs: readonly Run[] }) {
  if (items.length === 0) return null;
  return (
    <section
      aria-label="Needs you"
      tabIndex={items[0].kind === 'question' ? undefined : 0}
      className="focus-visible:ring-ring rounded-card mb-4 flex flex-col gap-1.5 outline-none focus-visible:ring-2"
    >
      {items.map((it) =>
        isAsk(it) ? (
          <AskCard key={it.item} it={it} who={it.kind === 'usage-limit' ? undefined : 'its agent'} pinned />
        ) : (
          <WaitingCard
            key={`${it.kind}:${it.item}`}
            it={it}
            why={whyOf(it, runs.find((r) => r.id === it.run))}
            actions={it.run ? <OpenRun run={it.run} /> : undefined}
            className="bg-surface-quaternary rounded-card shadow-card ring-state-waiting/60 p-2.5 ring-1"
          />
        )
      )}
    </section>
  );
}

/** The issue view plus what it waits on you for, the task's runs and mail. */
export function TaskDetail({
  data,
  actions,
}: {
  data: IssueData;
  actions: IssueActions;
}) {
  const runs = useRuns();
  const t = data.task;
  const mine = useMemo(() => runs.filter((r) => r.project === t.project && r.task === t.id).toReversed(), [runs, t]);
  const mail = useMail(t.id);
  const items = useOverseer().items;
  const needs = useMemo(() => needsOf(items, runs, { project: t.project, id: t.id, key: data.key }), [items, runs, t, data.key]);

  return (
    <IssueView data={data} actions={actions} top={<NeedsYou items={needs} runs={mine} />}>
      <Section title="Runs" count={mine.length || undefined}>
        {mine.length === 0 ? (
          <Empty>No runs.</Empty>
        ) : (
          mine.map((r) => {
            const out = isOutOfUsage(r);
            return (
              <ListRow
                key={r.id}
                role="button"
                // Its dates are long: `139d ago`.
                className="h-8 px-2 [--row-date:3.5rem]"
                onClick={() => show('run', { run: r.id })}
                leading={
                  out ? <HourglassIcon className="text-state-waiting size-3.5 shrink-0" /> : <RunStateGlyph state={r.state} />
                }
                title={
                  <>
                    {out ? outOfUsageWords(r.failure) : (notDoneLabel(r) ?? runStateLabel(r.state))}
                    <span className="text-muted-foreground font-book ml-1.5">{r.agent}</span>
                  </>
                }
                trailing={
                  <RowCell
                    col="turns"
                    className="text-muted-foreground font-book flex w-20 justify-end overflow-visible text-[12px] tabular-nums"
                  >
                    {out ? <TryAgain target={{ run: r.id }} /> : `${r.turns} turns`}
                  </RowCell>
                }
                date={<span title={when(r.updatedAtMs)}>{ago(r.updatedAtMs)}</span>}
              />
            );
          })
        )}
      </Section>

      {mail && (mail.items.length > 0 || mail.error) && (
        <Section title="Mail" count={mail.items.length || undefined}>
          {mail.error && <Empty>{mail.error}</Empty>}
          {mail.items.map((m) => (
            <div key={m.id} className="flex flex-col gap-0.5 px-2 py-1.5">
              <div className="text-muted-foreground font-book flex items-center gap-1.5 text-[12px]">
                <MailIcon className="size-3" />
                <span className="text-foreground font-medium">{who(m.from)}</span>
                {m.kind !== 'message' && <span>{m.kind}</span>}
                <span title={when(m.createdAtMs)} className="tabular-nums">
                  · {ago(m.createdAtMs)}
                </span>
              </div>
              <IdMarkdown content={m.body} />
            </div>
          ))}
        </Section>
      )}
    </IssueView>
  );
}
