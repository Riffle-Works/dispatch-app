// My week: one person's open tasks by milestone (`planning.week`), what is due
// this week first, with each milestone's date, standing and progress, and the
// week's planned points against their capacity. The person is the operator
// unless another is picked (the people come from `planning.allocation`); the
// pick is kept per project. A row dispatches its task (or opens its live run),
// a milestone's header the person's tasks in it, and picked rows go together,
// as on Tasks. Same data and words as defaults/mods/week.
// `show('week', {project, person, today})` opens it on any of them.
import { ArrowUpRightIcon, PlayIcon } from 'lucide-react';
import { memo, useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';

import { Empty } from '@/components/Empty';
import {
  Bar,
  day,
  health,
  HealthDot,
  keyCell,
  left,
  Meter,
  openTask,
  person as name,
  ProjectSelect,
  pts,
  usePlanning,
  useProjectPick,
  useTaskKeys,
} from '@/components/planning';
import { PriorityGlyph, StatusGlyph } from '@/components/task-glyphs';
import { NeedMark, useNeeds } from '@/components/need-mark';
import type { Need } from '@/components/needs';
import type { CoreMethods } from '@/core/methods.gen';
import { type Task, useCoreState, useRuns, useTasks } from '@/core/store';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { GroupHeader } from '@/ui/ai/group-header';
import { ListRow } from '@/ui/ai/list-row';
import { Pill } from '@/ui/ai/pill';
import { Button } from '@/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { planDispatch } from '@/views/issue/bulk-dispatch';
import { dispatchMany, dispatchOrOpen } from '@/views/issue/DispatchButton';
import { DispatchSplit } from '@/views/issue/DispatchSplit';
import { failureText, runAction, type RunAction } from '@/views/issue/run-action';
import { LiveDot } from '@/views/issues/groups';
import { GroupBox, noShiftSelect, RowBox, type RowSelect, uid, useRowSelect } from '@/views/issues/row-select';
import { forTask } from '@/views/issues/model';
import { SelectionBar, useIsSelected } from '@/views/issues/SelectionBar';

import { peopleOf } from './people';

type Week = CoreMethods['planning.week']['result'];
type Section = Week['sections'][number];
type Row = Section['rows'][number];
type Args = { project?: string; person?: string | null; today?: string };

const NO_RUN: RunAction = { kind: 'none' };
const NO_TASKS: readonly Task[] = [];

const personKey = (project: string) => `week.person.${project}`;
/** Who was last picked in a project; null is the operator. */
function savedPerson(project: string | null): string | null {
  if (project === null) return null;
  try {
    return localStorage.getItem(personKey(project));
  } catch {
    return null;
  }
}

function dispatch(task: Task, context?: string) {
  dispatchOrOpen(task, context).catch((e: unknown) => toast.error(failureText(e)));
}

export default function WeekPanel() {
  const args = usePanelArgs<Args>('week');
  const frame = useFrame();
  const core = useCoreState();
  const { projects, project, pick } = useProjectPick('week', args.project);
  const id = project?.id ?? null;
  // `null` is the operator, as the core decides who that is.
  const [chosen, setChosen] = useState<string | null>(() => ('person' in args ? (args.person ?? null) : savedPerson(id)));
  const [last, setLast] = useState({ args, id });
  if (last.args !== args || last.id !== id) {
    setLast({ args, id });
    if (last.args !== args && 'person' in args) setChosen(args.person ?? null);
    else if (last.id !== id) setChosen(savedPerson(id));
  }
  const choose = (person: string | null) => {
    setChosen(person);
    if (id === null) return;
    try {
      if (person === null) localStorage.removeItem(personKey(id));
      else localStorage.setItem(personKey(id), person);
    } catch {}
  };
  const today = args.today ? { today: args.today } : {};
  const week = usePlanning(
    'planning.week',
    id === null ? null : { project: id, ...(chosen ? { person: chosen } : {}), ...today }
  );
  const alloc = usePlanning('planning.allocation', id === null ? null : { project: id, ...today });
  const w = week.data;
  // The operator, as the core knows them in this project; an older core only says whose week it is.
  const mine = useMemo(() => {
    if (!w) return null;
    return w.you ?? (chosen === null ? { person: w.person, names: [] } : null);
  }, [w, chosen]);
  const shown = chosen ?? w?.person ?? null;
  const isMe = chosen === null;
  const people = useMemo(
    () => peopleOf(mine, (alloc.data?.people ?? []).map((p) => p.person), chosen),
    [mine, alloc.data, chosen]
  );

  const tasks = useTasks();
  const byId = useMemo(() => new Map(tasks.filter((t) => t.project === id).map((t) => [t.id, t])), [tasks, id]);
  const titleOf = (task: string) => {
    const t = byId.get(task);
    return t && String(t.fields.title ?? t.key ?? 'Untitled');
  };

  const groups = useMemo(() => {
    const s = w?.sections ?? [];
    return [
      ['This week', s.filter((x) => x.thisWeek)],
      ['Later', s.filter((x) => !x.thisWeek)],
    ] as const;
  }, [w]);

  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const fold = useCallback(
    (key: string) =>
      setFolded((was) => {
        const next = new Set(was);
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    []
  );
  const listed = useMemo(() => {
    const rows = (w?.sections ?? []).flatMap((s) => s.rows);
    return rows.map((r) => byId.get(r.id)).filter((t): t is Task => !!t);
  }, [w, byId]);
  const order = useMemo(
    () =>
      groups.flatMap(([, sections]) =>
        sections.filter((s) => !folded.has(sectionKey(s))).flatMap((s) => s.rows.map((r) => `${id}/${r.id}`))
      ),
    [groups, folded, id]
  );
  const select = useRowSelect(w ? listed : NO_TASKS, order);

  const notReady =
    core.state !== 'connected'
      ? 'Waiting for the core…'
      : projects.length === 0
        ? 'No projects.'
        : week.error !== null && w === null
          ? `The week could not be read: ${week.error}`
          : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title={isMe ? 'My week' : `${name(shown)}'s week`}>
        {people.length > 1 && (
          <Select value={shown ?? ''} onValueChange={(v) => v && choose(v === mine?.person ? null : v)}>
            <SelectTrigger size="sm" aria-label="Person" data-bench="person">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {people.map((p) => (
                <SelectItem key={p} value={p}>
                  {p === mine?.person ? `${name(p)} (you)` : name(p)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {project && <ProjectSelect projects={projects} value={project.id} onChange={pick} />}
        <div data-tauri-drag-region className="h-full flex-1" />
        {w && <span className="text-muted-foreground font-book text-[12px] tabular-nums">{day(w.today)}</span>}
      </PanelHeader>
      {notReady !== null ? (
        <Empty className="m-auto">{notReady}</Empty>
      ) : w === null ? null : (
        <div className="relative flex min-h-0 flex-1 flex-col">
          <Summary w={w} />
          <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-16" role="list">
            {w.sections.length === 0 && (
              <Empty className="px-2 py-3">
                Nothing open for {isMe ? 'you' : name(shown)}.
              </Empty>
            )}
            {groups.map(([label, sections]) =>
              sections.length === 0 ? null : (
                <div key={label}>
                  <div className="text-muted-foreground flex h-7 items-center gap-1.5 px-2 pt-1 text-[11px] font-medium">
                    {label}
                    <span className="font-book tabular-nums">{sections.reduce((n, s) => n + s.rows.length, 0)}</span>
                  </div>
                  {sections.map((s) => (
                    <Milestone
                      key={sectionKey(s)}
                      s={s}
                      project={id!}
                      projectTitle={s.project ? titleOf(s.project) : undefined}
                      byId={byId}
                      select={select}
                      collapsed={folded.has(sectionKey(s))}
                      onFold={fold}
                    />
                  ))}
                </div>
              )
            )}
          </div>
          <SelectionBar store={select.store} selected={select.selected} />
        </div>
      )}
    </div>
  );
}

const sectionKey = (s: Section) => s.milestone ?? 'none';

/** The week at a glance: counts, and this week's points against capacity. */
function Summary({ w }: { w: Week }) {
  const t = w.totals;
  const cap = w.capacity ?? null;
  const planned = t.pointsThisWeek ?? 0;
  const over = cap !== null && planned > cap;
  const stat = (label: string, n: number, tone?: string) => (
    <span className="flex items-baseline gap-1">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tabular-nums" style={tone && n > 0 ? { color: tone } : undefined}>
        {n}
      </span>
    </span>
  );
  return (
    <div className="border-border-subtle flex h-8 shrink-0 items-center gap-4 border-b px-3.5 text-[12px]">
      {stat('Open', t.open)}
      {stat('Due this week', t.thisWeek)}
      {stat('Overdue', t.overdue, 'var(--red)')}
      {stat('New to you', t.new, 'var(--accent)')}
      <span className="flex-1" />
      <span className="flex items-center gap-2">
        <span className="text-muted-foreground">This week</span>
        <span className={cn('font-book tabular-nums', over ? 'text-(--red)' : 'text-(--text-secondary)')}>
          {cap === null ? `${pts(planned)}, no capacity set` : `${pts(planned)} of ${pts(cap)}`}
        </span>
        {cap !== null && <Bar share={cap > 0 ? planned / cap : 0} color={over ? 'var(--red)' : 'var(--accent)'} className="w-20" />}
      </span>
    </div>
  );
}

/** One milestone: its header (standing, title, project, date, progress, and
 * Dispatch for the person's own tasks in it) and its rows. */
const Milestone = memo(function Milestone({
  s,
  project,
  projectTitle,
  byId,
  select,
  collapsed,
  onFold,
}: {
  s: Section;
  project: string;
  projectTitle?: string;
  byId: ReadonlyMap<string, Task>;
  select: RowSelect;
  collapsed: boolean;
  onFold: (key: string) => void;
}) {
  const runs = useRuns();
  const needs = useNeeds();
  const tasks = s.rows.map((r) => byId.get(r.id)).filter((t): t is Task => !!t);
  const ready = planDispatch(runs, tasks).start.length;
  const [busy, setBusy] = useState(false);
  const dispatchAll = async (context?: string) => {
    setBusy(true);
    try {
      await dispatchMany(tasks, context);
    } finally {
      setBusy(false);
    }
  };
  const [words, color] = health(s.status);
  const p = s.progress ?? { completed: 0, scope: 0 };
  return (
    <div className="pt-1">
      <GroupHeader
        className="h-8"
        tint={color}
        icon={<HealthDot status={s.status} />}
        name={
          <span className="flex min-w-0 items-center gap-2">
            <GroupBox select={select} ids={tasks.map(uid)} label="Select these tasks" />
            {s.milestone ? (
              <button
                type="button"
                className="hover:text-foreground truncate text-left"
                onClick={() => openTask(project, s.milestone!)}
              >
                {s.title ?? 'No milestone'}
              </button>
            ) : (
              (s.title ?? 'No milestone')
            )}
          </span>
        }
        count={s.rows.length}
        collapsed={collapsed}
        onToggle={() => onFold(sectionKey(s))}
        actions={
          <span className="font-book flex items-center gap-3 text-[12px]">
            {projectTitle && <span className="text-muted-foreground max-w-40 truncate">{projectTitle}</span>}
            {s.milestone && (
              <span className="text-muted-foreground tabular-nums">{s.due ? day(s.due) : 'No target date'}</span>
            )}
            {s.due && (
              <span
                className={cn('w-[72px] tabular-nums', (s.daysLeft ?? 0) < 0 ? 'text-(--red)' : 'text-muted-foreground')}
              >
                {left(s.daysLeft)}
              </span>
            )}
            {s.due && (
              <span className="w-16" style={{ color }}>
                {words}
              </span>
            )}
            {s.milestone && <Meter completed={p.completed} scope={p.scope} />}
            <span className="flex w-28 justify-end">
              {ready > 0 && (
                <DispatchSplit label={`Dispatch ${ready}`} disabled={busy} onDispatch={(context) => void dispatchAll(context)} />
              )}
            </span>
          </span>
        }
      />
      {!collapsed &&
        s.rows.map((r) => {
          const task = byId.get(r.id);
          const action = task ? runAction(runs, task) : NO_RUN;
          return (
            <TaskRow
              key={r.id}
              r={r}
              project={project}
              task={task}
              run={action.kind === 'open' ? action.run : null}
              need={(task && forTask(needs, task)) ?? null}
              canDispatch={action.kind === 'dispatch'}
              select={select}
            />
          );
        })}
    </div>
  );
});

/** A row's action: Open run while an agent has the task, else Dispatch. A quiet
 * play mark at rest, the whole button (its chevron adds context) on hover or
 * focus. Clicks stay here, so they never open the task. */
function RowAction({ task, run }: { task: Task; run: string | null }) {
  return (
    <span
      className="flex w-[104px] shrink-0 items-center justify-end"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {run !== null ? (
        <Button size="xs" variant="secondary" onClick={() => show('run', { run })}>
          <ArrowUpRightIcon />
          Open run
        </Button>
      ) : (
        <>
          <PlayIcon
            aria-hidden
            className="text-muted-foreground mr-1.5 size-3 group-focus-within/row:hidden group-hover/row:hidden group-focus-visible/row:hidden group-has-[[data-popup-open]]/row:hidden"
          />
          <span className="hidden items-center group-focus-within/row:flex group-hover/row:flex group-focus-visible/row:flex has-[[data-popup-open]]:flex">
            <DispatchSplit onDispatch={(context) => dispatch(task, context)} />
          </span>
        </>
      )}
    </span>
  );
}

const TaskRow = memo(function TaskRow({
  r,
  project,
  task,
  run,
  need,
  canDispatch,
  select,
}: {
  r: Row;
  project: string;
  task: Task | undefined;
  /** Its live run, when an agent has it. */
  run: string | null;
  /** What it waits on you for, as Tasks marks it. */
  need: Need | null;
  canDispatch: boolean;
  select: RowSelect;
}) {
  const keys = useTaskKeys();
  const id = `${project}/${r.id}`;
  const selected = useIsSelected(select.store, id);
  return (
    <ListRow
      role="listitem"
      className={cn('h-8 px-2', selected && 'bg-surface-selected hover:bg-surface-selected')}
      select={<RowBox select={select} id={id} />}
      leading={<PriorityGlyph priority={r.priority} />}
      id={keyCell(keys, r.id)}
      status={<StatusGlyph status={r.status} />}
      title={r.title}
      onMouseDown={noShiftSelect}
      onClick={(e) => select.click(id, e) || openTask(project, r.id)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key === 'd' && task) {
          e.preventDefault();
          dispatch(task);
        } else if (e.key === 'x') {
          e.preventDefault();
          select.tick(id, false);
        }
      }}
      trailing={
        <span className="font-book flex items-center gap-2 text-[12px]">
          {need ? <NeedMark need={need} detail={false} /> : run !== null && <LiveDot className="size-1.5" />}
          {r.new && <Pill className="h-5 px-1.5 text-[11px] text-(--accent)">new</Pill>}
          {r.due && <span className="text-muted-foreground tabular-nums">due {day(r.due)}</span>}
          <span
            className={cn(
              'w-12 text-right tabular-nums',
              r.estimate == null ? 'text-(--text-ghost)' : 'text-muted-foreground'
            )}
          >
            {r.estimate == null ? '–' : pts(r.estimate)}
          </span>
          {task && (run !== null || canDispatch) ? <RowAction task={task} run={run} /> : <span className="w-[104px]" />}
        </span>
      }
    />
  );
});
