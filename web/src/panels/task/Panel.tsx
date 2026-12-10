// The task page: the issue page (views/issue, app lane U3) under this
// panel's header, with the task's runs and the mail about it as extra
// sections above its activity. Opened with `show('task', { project, id })`.
import { MailIcon } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useState } from 'react';

import { Empty } from '@/components/Empty';
import { Markdown } from '@/components/Markdown';
import { RunStateGlyph, runStateLabel } from '@/components/run-glyphs';
import { call, useCoreEvent, useCoreState, useProjects, useRuns } from '@/core/store';
import { PanelHeader } from '@/shell/layout';
import { show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { ListRow } from '@/ui/ai/list-row';
import { IssueCopyActions, IssueMoreActions, IssueView, useIssue, useIssueActions } from '@/views/issue';

import { ago, title, when, who } from './words';

type Args = { project?: string; id?: string };
type Mail = { id: string; from: string; kind: string; body: string; createdAtMs: number };

/** The task to show: the one asked for, else the last one shown (⌘K opens it bare). */
function useTarget(): Args {
  const args = usePanelArgs<Args>('task');
  const [last] = useState<Args>(() => {
    try {
      return JSON.parse(localStorage.getItem('task.last') ?? '{}') as Args;
    } catch {
      return {};
    }
  });
  const at = args.id ? args : last;
  useEffect(() => {
    if (!args.id) return;
    try {
      localStorage.setItem('task.last', JSON.stringify({ project: args.project, id: args.id }));
    } catch {}
  }, [args.project, args.id]);
  return at;
}

/** Mail that mentions the task. The snapshot has no mail: read once, again on `message.` events. */
function useMail(id: string | undefined) {
  const [mail, setMail] = useState<{ for: string; items: Mail[]; error?: string } | null>(null);
  const [tick, setTick] = useState(0);
  useCoreEvent(['message.'], () => setTick((n) => n + 1));
  useEffect(() => {
    if (!id) return;
    let live = true;
    call('message.inbox', { limit: 200 })
      .then((inbox) => {
        if (!live) return;
        const items = inbox.items.filter((m) => JSON.stringify(m).includes(id)).map((m) => m.message as Mail);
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

export default function TaskPage() {
  const frame = useFrame();
  const core = useCoreState();
  const at = useTarget();
  const projects = useProjects();
  const runs = useRuns();
  const data = useIssue(at.project, at.id);
  const actions = useIssueActions(data);
  const t = data?.task ?? null;
  const project = projects.find((p) => p.id === t?.project);
  const mine = useMemo(
    () => (t ? runs.filter((r) => r.project === t.project && r.task === t.id) : []).toReversed(),
    [runs, t]
  );
  const mail = useMail(t?.id);
  const parentTask = data?.parent;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden}>
        {t && data ? (
          <nav aria-label="Where" className="text-muted-foreground flex min-w-0 items-center gap-1 pl-1">
            <button
              type="button"
              className="hover:text-foreground truncate font-medium"
              onClick={() => show('board', { project: t.project })}
            >
              {project?.name ?? t.project}
            </button>
            {parentTask && (
              <>
                <span aria-hidden>›</span>
                <button
                  type="button"
                  className="hover:text-foreground max-w-[200px] truncate"
                  onClick={() => show('task', { project: t.project, id: parentTask.id })}
                >
                  {title(parentTask)}
                </button>
              </>
            )}
            <span aria-hidden>›</span>
            <span className="text-foreground font-book truncate tabular-nums">{data.key}</span>
          </nav>
        ) : (
          <div className="truncate pl-1 font-medium">Task</div>
        )}
        <div className="flex-1" />
        {t?.pending && <span className="text-muted-foreground font-book text-[12px]">Not yet synced</span>}
        {data && <IssueCopyActions data={data} />}
        {data && <IssueMoreActions data={data} actions={actions} onDeleted={() => show('issues', { project: data.task.project })} />}
      </PanelHeader>

      {core.state !== 'connected' ? (
        <Empty className="m-auto">Waiting for the core…</Empty>
      ) : !at.id ? (
        <Empty className="m-auto">No task open.</Empty>
      ) : !data ? (
        <Empty className="m-auto">No task {at.id}.</Empty>
      ) : (
        <IssueView data={data} actions={actions}>
          <Section title="Runs" count={mine.length || undefined}>
            {mine.length === 0 ? (
              <Empty>No runs.</Empty>
            ) : (
              mine.map((r) => (
                <ListRow
                  key={r.id}
                  role="button"
                  className="h-8 px-2"
                  onClick={() => show('run', { run: r.id })}
                  leading={<RunStateGlyph state={r.state} />}
                  title={
                    <>
                      {runStateLabel(r.state)}
                      <span className="text-muted-foreground font-book ml-1.5">{r.agent}</span>
                    </>
                  }
                  trailing={
                    <span className="text-muted-foreground font-book text-[12px] tabular-nums">
                      {r.turns} turns · ${r.costUsd.toFixed(2)}
                    </span>
                  }
                  date={<span title={when(r.updatedAtMs)}>{ago(r.updatedAtMs)}</span>}
                />
              ))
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
                  <p className="font-book text-[13px] leading-[1.55] whitespace-pre-wrap">{m.body}</p>
                </div>
              ))}
            </Section>
          )}
        </IssueView>
      )}
    </div>
  );
}
