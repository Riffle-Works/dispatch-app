// The task page, as defaults/mods/task shows it, laid out like Linear's issue
// page: the title, description, sub-tasks, runs, the mail about it and its
// activity (records) with a comment box, and the properties in a column on
// the right. Status and priority change in place (`task.set`, with the field
// revs as `base`). Opened with `show('task', { project, id })`; everything but
// the mail is in the store, so nothing here waits on a read.
import { CircleAlertIcon, MailIcon } from 'lucide-react';
import { memo, type ReactNode, useEffect, useMemo, useState } from 'react';

import { Empty } from '@/components/Empty';
import { Markdown } from '@/components/Markdown';
import { RunStateGlyph, runStateLabel } from '@/components/run-glyphs';
import { PriorityGlyph, STATUS_ORDER, StatusGlyph, statusLabel } from '@/components/task-glyphs';
import { call, type Task, useCoreEvent, useCoreState, useList, useProjects, useRuns, useTasks } from '@/core/store';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { ListRow } from '@/ui/ai/list-row';
import { PromptBar } from '@/ui/ai/prompt-bar';

import { Properties } from './Properties';
import { ago, entryText, field, title, when, who } from './words';

type Args = { project?: string; id?: string };
type Claim = { project: string; task: string; holder: string };
type Mail = { id: string; from: string; kind: string; body: string; createdAtMs: number };
type Record_ = Task['records'][number];

const KIND: Record<string, string> = {
  comment: 'commented',
  finding: 'found',
  ledger: 'logged',
  evidence: 'recorded evidence',
};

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
    <section className="mt-6 flex flex-col">
      <h3 className="text-muted-foreground flex h-7 items-center gap-1.5 px-2 text-[11px] font-medium">
        {title}
        {count !== undefined && <span className="font-book tabular-nums">{count}</span>}
      </h3>
      {children}
    </section>
  );
}

const Activity = memo(function Activity({ r }: { r: Record_ }) {
  const finding = r.kind === 'finding';
  return (
    <div className="flex flex-col gap-0.5 px-2 py-1.5">
      <div className="text-muted-foreground font-book flex items-center gap-1.5 text-[12px]">
        <span className="text-foreground font-medium">{who(r.actor)}</span>
        <span className={cn(finding && 'text-state-working')}>{KIND[r.kind] ?? r.kind}</span>
        <span title={when(r.atMs)} className="tabular-nums">
          · {ago(r.atMs)}
        </span>
      </div>
      <div
        className={cn(
          'font-book text-[13px] leading-[1.55] whitespace-pre-wrap [overflow-wrap:anywhere]',
          finding && 'border-state-working border-l-2 pl-2'
        )}
      >
        {entryText(r.entry)}
      </div>
    </div>
  );
});

export default function TaskPage() {
  const frame = useFrame();
  const core = useCoreState();
  const at = useTarget();
  const projects = useProjects();
  const tasks = useTasks();
  const runs = useRuns();
  const claims = useList<Claim>('claims');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const t = useMemo(
    () => tasks.find((x) => x.id === at.id && (!at.project || x.project === at.project)) ?? null,
    [tasks, at.id, at.project]
  );
  const project = projects.find((p) => p.id === t?.project);
  const children = useMemo(
    () => (t ? tasks.filter((x) => x.project === t.project && field(x, 'parent') === t.id) : []),
    [tasks, t]
  );
  const mine = useMemo(
    () => (t ? runs.filter((r) => r.project === t.project && r.task === t.id) : []).toReversed(),
    [runs, t]
  );
  const holders = useMemo(
    () => (t ? claims.filter((c) => c.project === t.project && c.task === t.id).map((c) => c.holder) : []),
    [claims, t]
  );
  const statuses = useMemo(() => {
    const seen = t ? tasks.filter((x) => x.project === t.project).map((x) => String(field(x, 'status'))) : [];
    return [...new Set([...STATUS_ORDER, ...seen])].filter((s) => s !== 'undefined');
  }, [tasks, t]);
  const mail = useMail(t?.id);
  useEffect(() => setError(null), [t?.id]);

  const comment = async () => {
    const text = draft.trim();
    if (!t || text === '' || sending) return;
    setSending(true);
    setDraft('');
    try {
      await call('task.comment', { project: t.project, id: t.id, text });
      setError(null);
    } catch (e) {
      setDraft(text);
      setError(`Not sent: ${e}`);
    } finally {
      setSending(false);
    }
  };

  const body = field(t, 'body');
  const parent = field(t, 'parent');
  const parentTask = parent ? tasks.find((x) => x.project === t?.project && x.id === parent) : undefined;
  const done = children.filter((c) => ['done', 'landed'].includes(String(field(c, 'status')))).length;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden}>
        {t ? (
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
            <span className="text-foreground font-book truncate tabular-nums">{t.id}</span>
          </nav>
        ) : (
          <div className="truncate pl-1 font-medium">Task</div>
        )}
        <div className="flex-1" />
        {t?.pending && <span className="text-muted-foreground font-book text-[12px]">Not yet synced</span>}
      </PanelHeader>

      {core.state !== 'connected' ? (
        <Empty className="m-auto">The task appears once a core is connected.</Empty>
      ) : !at.id ? (
        <Empty className="m-auto">Open a task from the board to see it here.</Empty>
      ) : !t ? (
        <Empty className="m-auto">No task {at.id} here. It may have been removed.</Empty>
      ) : (
        <div className="shadow-hairline-top flex min-h-0 flex-1">
          <main className="min-h-0 min-w-0 flex-1 overflow-y-auto" data-bench-scroll>
            <div className="mx-auto flex w-full max-w-[720px] flex-col px-4 pt-5 pb-6">
              <h1 className="px-2 text-[18px] leading-snug font-semibold">{title(t)}</h1>
              <div className="mt-2 px-2">
                {typeof body === 'string' && body.trim() !== '' ? (
                  <Markdown content={body} />
                ) : (
                  <p className="text-muted-foreground font-book text-[13px]">No description.</p>
                )}
              </div>

              {children.length > 0 && (
                <Section title="Sub-tasks" count={`${done}/${children.length}`}>
                  {children.map((c) => (
                    <ListRow
                      key={c.id}
                      role="button"
                      className="h-8 px-2"
                      onClick={() => show('task', { project: c.project, id: c.id })}
                      leading={<PriorityGlyph priority={String(field(c, 'priority') ?? 'none')} />}
                      id={c.id}
                      status={<StatusGlyph status={String(field(c, 'status') ?? 'backlog')} />}
                      title={title(c)}
                    />
                  ))}
                </Section>
              )}

              <Section title="Runs" count={mine.length || undefined}>
                {mine.length === 0 ? (
                  <Empty>No agent has run on this task yet. Ask the Overseer to send one.</Empty>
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

              <Section title="Activity">
                <div className="text-muted-foreground font-book px-2 py-1 text-[12px]">
                  {field(t, 'creator') ? `${who(String(field(t, 'creator')))} created the task` : 'Created'}
                  {field(t, 'created') ? ` · ${ago(Date.parse(String(field(t, 'created'))))}` : ''}
                </div>
                {t.records.map((r) => (
                  <Activity key={r.seq} r={r} />
                ))}
                <div className="mt-2 flex flex-col gap-1.5">
                  {error && (
                    <div className="text-state-failed font-book flex items-start gap-1.5 px-2 text-[12px]">
                      <CircleAlertIcon className="mt-[2px] size-3.5 shrink-0" />
                      {error}
                    </div>
                  )}
                  <PromptBar
                    value={draft}
                    onChange={setDraft}
                    onSubmit={() => void comment()}
                    disabled={sending}
                    placeholder="Leave a comment"
                    ariaLabel="Comment on the task"
                  />
                </div>
              </Section>
            </div>
          </main>
          <Properties
            task={t}
            statuses={statuses}
            holders={holders}
            parent={parentTask}
            onError={setError}
          />
        </div>
      )}
    </div>
  );
}
