// My week: one person's open tasks by milestone (`planning.week`), what is due
// this week first, with each milestone's date, standing and progress, and the
// week's planned points against their capacity. The person is the operator
// unless another is picked (the people come from `planning.allocation`).
// Same data and words as defaults/mods/week.
// `show('week', {project, person, today})` opens it on any of them.
import { memo, useMemo, useState } from 'react';

import { Empty } from '@/components/Empty';
import {
  Bar,
  day,
  health,
  HealthDot,
  left,
  Meter,
  openTask,
  person as name,
  ProjectSelect,
  pts,
  usePlanning,
  useProjectPick,
} from '@/components/planning';
import { PriorityGlyph, StatusGlyph } from '@/components/task-glyphs';
import type { CoreMethods } from '@/core/methods.gen';
import { useCoreState, useTasks } from '@/core/store';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { GroupHeader } from '@/ui/ai/group-header';
import { ListRow } from '@/ui/ai/list-row';
import { Pill } from '@/ui/ai/pill';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';

type Week = CoreMethods['planning.week']['result'];
type Section = Week['sections'][number];
type Row = Section['rows'][number];
type Args = { project?: string; person?: string | null; today?: string };

export default function WeekPanel() {
  const args = usePanelArgs<Args>('week');
  const frame = useFrame();
  const core = useCoreState();
  const { projects, project, pick } = useProjectPick('week', args.project);
  // `null` is the operator, as the core decides who that is.
  const [chosen, setChosen] = useState<string | null>(null);
  const [lastArgs, setLastArgs] = useState(args);
  if (lastArgs !== args) {
    setLastArgs(args);
    if ('person' in args) setChosen(args.person ?? null);
  }
  const today = args.today ? { today: args.today } : {};
  const id = project?.id ?? null;
  const week = usePlanning(
    'planning.week',
    id === null ? null : { project: id, ...(chosen ? { person: chosen } : {}), ...today }
  );
  const alloc = usePlanning('planning.allocation', id === null ? null : { project: id, ...today });
  const w = week.data;
  // The operator, as the core named them the last time no one else was picked.
  const [me, setMe] = useState<string | null>(null);
  if (w && chosen === null && me !== w.person) setMe(w.person);
  const shown = chosen ?? w?.person ?? null;
  const isMe = chosen === null || chosen === me;
  const people = useMemo(
    () => [...new Set([me, ...(alloc.data?.people ?? []).map((p) => p.person), shown])].filter((p): p is string => !!p),
    [me, alloc.data, shown]
  );

  const tasks = useTasks();
  const titles = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of tasks) if (t.project === id) m.set(t.id, String(t.fields.title ?? t.id));
    return m;
  }, [tasks, id]);

  const groups = useMemo(() => {
    const s = w?.sections ?? [];
    return [
      ['This week', s.filter((x) => x.thisWeek)],
      ['Later', s.filter((x) => !x.thisWeek)],
    ] as const;
  }, [w]);

  const notReady =
    core.state !== 'connected'
      ? 'My week appears once a core is connected.'
      : projects.length === 0
        ? 'No projects yet. Add one with dispatch-core project add <folder>.'
        : week.error !== null && w === null
          ? `The week could not be read: ${week.error}`
          : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title={isMe ? 'My week' : `${name(shown)}'s week`}>
        {people.length > 1 && (
          <Select value={shown ?? ''} onValueChange={(v) => v && setChosen(v === me ? null : v)}>
            <SelectTrigger size="sm" aria-label="Person" data-bench="person">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {people.map((p) => (
                <SelectItem key={p} value={p}>
                  {p === me ? `${name(p)} (you)` : name(p)}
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
        <>
          <Summary w={w} />
          <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2" role="list">
            {w.sections.length === 0 && (
              <Empty className="px-2 py-3">
                Nothing open for {isMe ? 'you' : name(shown)}. Allocation gives each project&apos;s lead its next
                milestone&apos;s tasks.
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
                    <Milestone key={s.milestone ?? 'none'} s={s} project={id!} projectTitle={s.project ? titles.get(s.project) : undefined} />
                  ))}
                </div>
              )
            )}
          </div>
        </>
      )}
    </div>
  );
}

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

/** One milestone: its header (standing, title, project, date, progress) and its rows. */
const Milestone = memo(function Milestone({
  s,
  project,
  projectTitle,
}: {
  s: Section;
  project: string;
  projectTitle?: string;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [words, color] = health(s.status);
  const p = s.progress ?? { completed: 0, scope: 0 };
  return (
    <div className="pt-1">
      <GroupHeader
        className="h-8"
        tint={color}
        icon={<HealthDot status={s.status} />}
        name={
          s.milestone ? (
            <button
              type="button"
              className="hover:text-foreground truncate text-left"
              onClick={() => openTask(project, s.milestone!)}
            >
              {s.title ?? 'No milestone'}
            </button>
          ) : (
            (s.title ?? 'No milestone')
          )
        }
        count={s.rows.length}
        collapsed={collapsed}
        onToggle={() => setCollapsed((c) => !c)}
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
          </span>
        }
      />
      {!collapsed && s.rows.map((r) => <TaskRow key={r.id} r={r} project={project} />)}
    </div>
  );
});

const TaskRow = memo(function TaskRow({ r, project }: { r: Row; project: string }) {
  return (
    <ListRow
      role="listitem"
      className="h-8 px-2"
      leading={<PriorityGlyph priority={r.priority} />}
      id={<span className="text-[12px]">{r.id}</span>}
      status={<StatusGlyph status={r.status} />}
      title={r.title}
      onClick={() => openTask(project, r.id)}
      trailing={
        <span className="font-book flex items-center gap-2 text-[12px]">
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
        </span>
      }
    />
  );
});
