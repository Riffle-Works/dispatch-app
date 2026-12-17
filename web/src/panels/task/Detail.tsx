// A task's page body, shared by the full task page (`Panel.tsx`) and the task
// modal (`shell/TaskModal.tsx`): the issue view (every field edits in place)
// with the task's runs and the mail about it above its activity.
import { HourglassIcon, MailIcon } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useState } from 'react';

import { Empty } from '@/components/Empty';
import { Markdown } from '@/components/Markdown';
import { RunStateGlyph, runStateLabel } from '@/components/run-glyphs';
import { TryAgain } from '@/components/usage';
import { call, useCoreEvent, useProjects, useRuns } from '@/core/store';
import { useDebounced } from '@/lib/debounce';
import { isOutOfUsage, outOfUsageWords } from '@/lib/usage';
import { show } from '@/shell/nav';
import { openTaskModal } from '@/shell/task-modal';
import { ListRow } from '@/ui/ai/list-row';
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
        onClick={() => show('board', { project: t.project })}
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
      <span className="text-foreground font-book truncate tabular-nums">{data.key}</span>
    </nav>
  );
}

/** The issue view plus the task's runs and mail. */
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

  return (
    <IssueView data={data} actions={actions}>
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
                className="h-8 px-2"
                onClick={() => show('run', { run: r.id })}
                leading={
                  out ? <HourglassIcon className="text-state-waiting size-3.5 shrink-0" /> : <RunStateGlyph state={r.state} />
                }
                title={
                  <>
                    {out ? outOfUsageWords(r.failure) : runStateLabel(r.state)}
                    <span className="text-muted-foreground font-book ml-1.5">{r.agent}</span>
                  </>
                }
                trailing={
                  out ? (
                    <TryAgain target={{ run: r.id }} />
                  ) : (
                    <span className="text-muted-foreground font-book text-[12px] tabular-nums">{r.turns} turns</span>
                  )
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
              <Markdown content={m.body} />
            </div>
          ))}
        </Section>
      )}
    </IssueView>
  );
}
