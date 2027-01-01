// Coming in, in the middle (the sidebar's top slot opens it): what waits on you
// (oldest first, each named by its task or session, with its answers as
// buttons, `overseer.answer`; `show('comingin', { item })` brings one into
// view), then
// the Overseer's other reports. Rows saying the same again fold into one with a
// count; a notification goes with ×, or all with Clear all (`overseer.dismiss`,
// kept in the core). What Needs you shows, or that resolved, is never repeated
// as a notification. Watching lists live watches, each with Stop (`watch.stop`).
import { CheckIcon, EyeIcon, XIcon } from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';

import { AskCard } from '@/components/AskCard';
import { isAsk } from '@/components/asks';
import { askedLine, ProjectTag, Refused, type Subject, SubjectLink, Undoable, useAnswer, useNamer } from '@/components/attention';
import { StopRun } from '@/components/StopRun';
import type { WorkState } from '@/components/work-state';
import { isLive } from '@/views/issue/run-action';
import { Empty } from '@/components/Empty';
import { call, type Item, type Line, type Run, useList, useOverseer, useRuns, type Watch } from '@/core/store';
import { highCount, issuesLabel } from '@/lib/security';
import { answerLabel, collapse, isCode, KIND_LABEL, KIND_VERB, legacyLive, SESSION_STATE } from '@/lib/names';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { useFrame } from '@/shell/frame';
import { usePanelArgs } from '@/shell/nav';
import { Columns, ColumnsRow } from '@/ui/ai/columns';
import { GroupHeader } from '@/ui/ai/group-header';
import { IconButton } from '@/ui/ai/icon-button';
import { Button } from '@/ui/button';

import { iconOf, waiting } from './model';

/** What happened, after the subject's name: a security item counts its run's issues. */
function verbOf(it: Item, runs: readonly Run[]): string {
  if (it.kind === 'security') {
    const n = highCount(runs.find((r) => r.id === it.run)?.security);
    if (n > 0) return issuesLabel(n);
  }
  return KIND_VERB[it.kind] ?? KIND_LABEL[it.kind] ?? it.kind;
}


const ago = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`;
};

/** `focus`: the arguments it was opened with from the sidebar (a new object each time), else null. */
type Focus = object | null;

/** Opened from its row in the sidebar: brought into view. */
function useFocus(focus: Focus) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus !== null) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [focus]);
  return ref;
}

/** An ask in Needs you: the card itself, with Stop when a live run asks. */
function Ask({ it, live, focus }: { it: Item; live: Run | null; focus: Focus }) {
  const ref = useFocus(focus);
  return (
    <div
      ref={ref}
      className={cn('rounded-control col-span-full flex min-w-0 flex-col gap-1 px-0.5 py-1', focus !== null && 'bg-surface-selected')}
    >
      <AskCard it={it} stop={live && <StopRun run={live.id} />} />
    </div>
  );
}

function Waiting({
  it,
  count,
  verb,
  live,
  focus,
}: {
  it: Item;
  count: number;
  verb: string;
  live: Run | null;
  focus: Focus;
}) {
  const { busy, done, held, refused, go, undo } = useAnswer(it);
  const subject = useNamer()(it);
  const k = iconOf(it.kind);
  const ref = useFocus(focus);
  const buttons = it.choices.filter((c) => c !== 'dismiss');
  const detail = it.kind === 'gate' || it.kind === 'question' ? askedLine(it, it.kind) : null;
  return (
    <ColumnsRow
      ref={ref}
      className={cn('rounded-control gap-y-1 px-2 py-1 text-[13px]', focus !== null && 'bg-surface-selected')}
    >
      <k.icon aria-hidden className={cn('size-3', k.tone)} />
      <span data-col="title" className="font-book flex h-6 min-w-0 items-center gap-1">
        <SubjectLink subject={subject} className="min-w-0 truncate" />
        <span className="text-muted-foreground sr-only shrink-0 @xl:not-sr-only">
          {verb}
          {count > 1 && <span className="tabular-nums"> ×{count}</span>}
        </span>
      </span>
      <span data-col="action" className="flex items-center gap-1.5">
        {!done &&
          !held &&
          buttons.map((c) => (
            <Button key={c} size="xs" variant="secondary" disabled={busy !== null} onClick={() => void go(c)}>
              {answerLabel(it.kind, c)}
            </Button>
          ))}
        {live && !done && !held && <StopRun run={live.id} />}
      </span>
      <ProjectCell tight subject={subject} />
      <span data-col="time" className="text-muted-foreground font-book text-right text-[11px] tabular-nums">
        {ago(it.atMs)}
      </span>
      <span data-col="dismiss" className="flex">
        {it.choices.includes('dismiss') && !done && !held && (
          <IconButton label="Dismiss" className="-my-1 size-5" onClick={() => void go('dismiss')}>
            <XIcon />
          </IconButton>
        )}
      </span>
      {detail && (
        <p
          className={cn(
            'text-muted-foreground col-[2/-1] text-[12px] leading-snug [overflow-wrap:anywhere]',
            // A gate shows all it asks to run, never a cut-off command.
            it.kind === 'gate' ? 'max-h-32 overflow-auto whitespace-pre-wrap' : 'line-clamp-2',
            it.kind === 'gate' && isCode(it.asked?.tool) ? 'font-mono text-[11px]' : 'font-book'
          )}
        >
          {detail}
          {subject.where && !subject.project && <span className="font-book"> · {subject.where}</span>}
        </p>
      )}
      {held ? (
        <Undoable onUndo={undo} className="col-[2/-1]" />
      ) : done ? (
        <div className="text-muted-foreground col-[2/-1] flex items-center gap-1 text-[12px]">
          <CheckIcon className="size-3" /> {answerLabel(it.kind, done)}
        </div>
      ) : null}
      {!held && !done && <Refused why={refused} project={it.project} className="col-[2/-1]" />}
    </ColumnsRow>
  );
}

/** A row's project, the same on every row. `tight`: a narrow page keeps only its colour. */
function ProjectCell({ subject, tight = false, className }: { subject: Subject; tight?: boolean; className?: string }) {
  return (
    <span data-col="project" className={cn('flex min-w-0', className)}>
      {subject.project && (
        <ProjectTag id={subject.projectId} name={subject.project} className={cn('max-w-28', tight && '*:last:hidden @xl:*:last:block')} />
      )}
    </span>
  );
}

/** One notification: a report the person has not cleared, folded with its repeats. */
function Notice({ l, count, onDismiss }: { l: Line; count: number; onDismiss: () => void }) {
  const subject = useNamer()({ ...(l.refs ?? {}) });
  return (
    <ColumnsRow className="rounded-control items-start px-2 py-1.5 text-[13px]">
      <span data-col="title" className="font-book line-clamp-3 min-w-0">
        {l.refs ? (
          <>
            <SubjectLink subject={subject} short />{' '}
            {SESSION_STATE[l.refs.state ?? ''] ?? l.refs.state ?? l.refs.kind}
          </>
        ) : (
          l.text
        )}
        {count > 1 && <span className="text-muted-foreground tabular-nums"> ×{count}</span>}
      </span>
      <ProjectCell subject={subject} className="mt-[2px]" />
      <span data-col="time" className="text-muted-foreground font-book mt-[2px] text-right text-[11px] tabular-nums">
        {ago(l.atMs)}
      </span>
      <span data-col="dismiss" className="flex">
        <IconButton label="Dismiss" className="-my-0.5 size-5" onClick={onDismiss}>
          <XIcon />
        </IconButton>
      </span>
    </ColumnsRow>
  );
}

/** One live watch: its title, what it checks, and Stop. */
function Watching({ w }: { w: Watch }) {
  const [busy, setBusy] = useState(false);
  const stop = async () => {
    setBusy(true);
    try {
      await call('watch.stop', { id: w.id });
    } catch {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-control flex items-center gap-1.5 px-2 py-1.5 text-[13px]">
      <EyeIcon
        className={cn('size-3 shrink-0', w.state === 'asking' ? 'text-state-waiting' : 'text-muted-foreground')}
      />
      <span className="min-w-0 flex-1 truncate">
        <span className="font-book">{w.title}</span>
        <span className="text-muted-foreground font-book text-[12px]">
          {' '}
          · {w.state === 'asking' ? 'awaiting approval' : w.what}
        </span>
      </span>
      <Button
        size="xs"
        variant="ghost"
        className="-my-1 h-5 px-1.5 text-[11px]"
        disabled={busy}
        onClick={() => void stop()}
      >
        Stop
      </Button>
    </div>
  );
}

function Section({
  title,
  state,
  count,
  action,
  children,
}: {
  title: string;
  /** Its colour, while it holds anything. */
  state?: WorkState;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col">
      <GroupHeader state={count ? state : undefined} name={title} count={count || undefined} actions={action} className="mt-1.5" />
      {children}
    </section>
  );
}

export default function ComingIn() {
  const o = useOverseer();
  const frame = useFrame();
  const args = usePanelArgs<{ item?: string }>('comingin');
  const [gone, setGone] = useState<Set<number>>(() => new Set());
  const items = waiting(o.items);
  // A flag's report is Needs you's while it waits and nothing once it doesn't:
  // what stays is care's word on a session that holds a task, and older lines.
  const flags = o.lines.filter(
    (l) =>
      l.role === 'report' &&
      !l.dismissed &&
      !gone.has(l.n) &&
      (l.refs ? l.refs.kind === 'session' : legacyLive(l.text))
  );
  const notices = collapse(
    flags,
    (l) => (l.refs ? `${l.refs.session}:${l.refs.state}` : l.text),
    (l) => l.atMs
  ).sort((a, b) => b.row.atMs - a.row.atMs);
  const runs = useRuns();
  const watches = useList<Watch>('watches').filter((w) => w.state !== 'ended');
  const conversation = o.conversation?.id;
  const dismiss = (ns: number[]) => {
    setGone((g) => new Set([...g, ...ns]));
    void call('overseer.dismiss', { conversation, lines: ns } as never).catch(() => {});
  };
  const clearAll = () => {
    const every = o.lines.filter((l) => l.role === 'report').map((l) => l.n);
    setGone(new Set(every));
    void call('overseer.dismiss', { conversation, lines: [] } as never).catch(() => {});
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Coming in" />
      <div className="@container mx-auto min-h-0 w-full max-w-3xl flex-1 overflow-y-auto px-3 pb-2">
        <Section title="Needs you" state="needs" count={items.length}>
          {items.length === 0 ? (
            <Empty>Nothing.</Empty>
          ) : (
            <Columns template="auto minmax(0,1fr) repeat(4,auto)">
              {items.map(({ row, count, all }) => {
                const run = row.run ? (runs.find((r) => r.id === row.run && isLive(r)) ?? null) : null;
                const focus = all.some((x) => x.item === args.item) ? args : null;
                return isAsk(row) ? (
                  <Ask key={row.item} it={row} live={run} focus={focus} />
                ) : (
                  <Waiting
                    key={row.item}
                    it={row}
                    count={count}
                    verb={verbOf(row, runs)}
                    live={run}
                    focus={focus}
                  />
                );
              })}
            </Columns>
          )}
        </Section>
        {watches.length > 0 && (
          <Section title="Watching" count={watches.length}>
            {watches.map((w) => (
              <Watching key={w.id} w={w} />
            ))}
          </Section>
        )}
        <Section
          title="Notifications"
          count={notices.length}
          action={
            notices.length > 0 && (
              <Button size="xs" variant="ghost" className="-mr-1 h-5 px-1.5 text-[11px]" onClick={clearAll}>
                Clear all
              </Button>
            )
          }
        >
          {notices.length === 0 ? (
            <Empty>Nothing new.</Empty>
          ) : (
            <Columns template="minmax(0,1fr) repeat(3,auto)">
              {notices.slice(0, 50).map(({ row, count, all }) => (
                <Notice key={row.n} l={row} count={count} onDismiss={() => dismiss(all.map((l) => l.n))} />
              ))}
            </Columns>
          )}
        </Section>
      </div>
    </div>
  );
}
