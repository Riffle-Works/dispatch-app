// Projects: every project and its milestones by initiative, with lead, dates,
// standing and why (`planning.progress`), progress, and each milestone's rubric
// gaps (`planning.rubric`); the planning audit's warnings (`planning.audit`) at
// the side. A row opens the container; its graph icon opens it on the Graph.
// Under each are its open tasks: tick some (or a milestone's box) to dispatch them.
// Same data and words as defaults/mods/projects.
// `show('projects', {project, today})` opens it on any project.
import { ChevronRightIcon, PlayIcon, WorkflowIcon } from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Empty } from '@/components/Empty';
import { call, type Project, type Task, useCoreEvent, useProjects, useTasks } from '@/core/store';
import type { CoreMethods } from '@/core/methods.gen';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { NoProjects } from '@/shell/add-project';
import { show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { openTaskModal } from '@/shell/task-modal';
import { GroupHeader } from '@/ui/ai/group-header';
import { IconButton } from '@/ui/ai/icon-button';
import { ListRow } from '@/ui/ai/list-row';
import { Pill } from '@/ui/ai/pill';
import { TextButton } from '@/ui/ai/text-button';
import { Button } from '@/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';
import { MilestoneDispatch, useMilestoneProgress } from '@/views/issue/MilestoneDispatch';
import type { MilestoneProgress } from '@/views/issue/milestone-dispatch';
import { GroupBox, type RowSelect, uid, useRowSelect } from '@/views/issues/row-select';
import { SelectionBar } from '@/views/issues/SelectionBar';

import { openByPlace } from './places';
import { TaskRow } from './TaskRow';

type Progress = CoreMethods['planning.progress']['result'];
type Rubric = CoreMethods['planning.rubric']['result'];
type Audit = CoreMethods['planning.audit']['result'];
type Container = Progress['containers'][number];
type Standing = Container['assessment']['status'];
type Args = { project?: string; today?: string };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Each standing's words and its dot's colour. */
const HEALTH: Record<Standing, [string, string]> = {
  on_track: ['on track', 'var(--green)'],
  at_risk: ['at risk', 'var(--amber)'],
  overdue: ['overdue', 'var(--red)'],
  unscheduled: ['no date', 'var(--text-ghost)'],
  complete: ['complete', 'var(--status-done)'],
  empty: ['no tasks', 'var(--text-ghost)'],
};
const REASONS: Record<string, string> = {
  unassigned_open: 'open work with nobody on it',
  stalled: 'nothing moved lately',
  behind_pace: 'behind pace',
};
const GAPS: Record<string, string> = {
  no_target_date: 'date',
  no_done_means: 'done means',
  no_project_lead: 'lead',
  no_tasks: 'tasks',
};
const WARNINGS: Record<string, string> = {
  slipping: 'Slipping',
  cycle: 'Cycle',
  over_allocated: 'Over capacity',
  blocked_chain: 'Blocked chain',
  due_after_container: 'Due after its container',
  no_lead: 'No lead',
  invalid_milestone: 'Next milestone incomplete',
  missing_estimate: 'Missing estimates',
  unplanned: 'In no milestone',
  no_capacity: 'No capacity set',
};
const RISKY = new Set<Standing>(['at_risk', 'overdue']);
const REFRESH_ON = ['task.', 'planning.', 'project.'];

const day = (s?: string | null) => (s ? `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}` : '');
const person = (p?: string | null) => (p ?? '').replace(/^human:/, '');
function left(n?: number | null) {
  if (n === null || n === undefined) return '';
  if (n < 0) return `${-n}d overdue`;
  return n === 0 ? 'due today' : `${n}d left`;
}

function saved(fallback: string | null) {
  try {
    return localStorage.getItem('projects.project') ?? fallback;
  } catch {
    return fallback;
  }
}

/** The rows folded shut, kept per viewer. */
function useFolded() {
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem('projects.folded') ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const fold = useCallback(
    (id: string) =>
      setFolded((was) => {
        const next = new Set(was);
        if (!next.delete(id)) next.add(id);
        try {
          localStorage.setItem('projects.folded', JSON.stringify([...next]));
        } catch {}
        return next;
      }),
    []
  );
  return [folded, fold] as const;
}

/** Opens a container in the task modal. */
function open(project: string, id: string) {
  openTaskModal(project, id);
}

/** Reads progress, the rubric and the audit, again whenever the board changes; keeps the last
 * answer while the next one comes. */
function usePlanning(project: string | null, today: string | null) {
  const [data, setData] = useState<{ key: string; progress: Progress; rubric: Rubric; audit: Audit } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useCoreEvent(REFRESH_ON, () => {
    if (timer.current !== null) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      setTick((n) => n + 1);
    }, 250);
  });
  useEffect(() => () => void (timer.current !== null && clearTimeout(timer.current)), []);
  useEffect(() => {
    if (project === null) return;
    let live = true;
    const p = today === null ? { project } : { project, today };
    Promise.all([call('planning.progress', p), call('planning.rubric', p), call('planning.audit', p)]).then(
      ([progress, rubric, audit]) => {
        if (!live) return;
        setData({ key: project, progress, rubric, audit });
        setError(null);
      },
      (e: unknown) => live && setError(`The projects could not be read: ${e instanceof Error ? e.message : String(e)}`)
    );
    return () => {
      live = false;
    };
  }, [project, today, tick]);
  // Another project's answer is not shown while this one's comes.
  return { data: data !== null && data.key === project ? data : null, error };
}

function Health({ a }: { a: Container['assessment'] }) {
  const [words, color] = HEALTH[a.status] ?? [a.status, 'var(--text-ghost)'];
  const why = a.reasons.map((r) => REASONS[r] ?? r).join(', ');
  return (
    <span className="flex w-24 min-w-0 shrink-0 items-center gap-1.5 text-[12px]" title={why || undefined}>
      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: color }} />
      <span
        className={cn('shrink-0', why !== '' && 'underline decoration-dotted underline-offset-2')}
        style={{ color: a.status === 'unscheduled' || a.status === 'empty' ? undefined : color }}
      >
        {words}
      </span>
    </span>
  );
}

function Meter({ p }: { p: Container['assessment']['progress'] }) {
  const share = p.scope > 0 ? p.completed / p.scope : 0;
  return (
    <span className="flex w-24 shrink-0 items-center gap-2">
      <span className="bg-surface-selected h-1 w-12 overflow-hidden rounded-full">
        <span className="block h-full rounded-full bg-(--status-done)" style={{ width: `${Math.round(share * 100)}%` }} />
      </span>
      <span className="text-muted-foreground font-mono text-[11px] tabular-nums">
        {p.completed}/{p.scope}
      </span>
    </span>
  );
}

/** A project or milestone; its box picks every open task `under` it. In a
 * narrow list the bar and the rubric give way first, then the dates, so the
 * title stays. */
function Row({
  c,
  project,
  dated,
  nested = false,
  gaps,
  select,
  under,
  folded,
  onFold,
  dispatch,
}: {
  c: Container;
  project: string;
  /** Whether anything on the page has dates; else their columns are left out. */
  dated: boolean;
  nested?: boolean;
  gaps: Rubric['milestones'][number]['rubric'] | null;
  select: RowSelect;
  under: readonly string[];
  folded: boolean;
  onFold: () => void;
  dispatch?: ReactNode;
}) {
  const isProject = c.kind === 'project';
  const a = c.assessment;
  const dates = c.start || c.due ? `${c.start ? `${day(c.start)} – ` : ''}${c.due ? day(c.due) : 'no date'}` : 'no dates';
  return (
    <ListRow
      role="listitem"
      indent={nested ? 1 : 0}
      className="h-8 px-2"
      onClick={() => open(project, c.id)}
      select={
        <>
          <span className="flex size-5 shrink-0" onClick={(e) => e.stopPropagation()}>
            {under.length > 0 && (
              <IconButton
                label={folded ? 'Show tasks' : 'Hide tasks'}
                aria-expanded={!folded}
                className="size-5"
                onClick={onFold}
              >
                <ChevronRightIcon className={cn('transition-transform duration-100', !folded && 'rotate-90')} />
              </IconButton>
            )}
          </span>
          <GroupBox select={select} ids={under} label={`Select ${c.title}'s tasks`} />
        </>
      }
      title={
        <span className={cn('flex min-w-0 items-center gap-2', !isProject && 'font-normal')}>
          <span className={cn('truncate', isProject && 'font-semibold')} title={c.title}>
            {c.title}
          </span>
          {isProject && (
            <span className={cn('font-book shrink-0 text-[12px]', c.lead ? 'text-muted-foreground' : 'text-(--amber)')}>
              {c.lead ? person(c.lead) : 'no lead'}
            </span>
          )}
          {a.isNext && <Pill className="h-5 shrink-0 px-1.5 text-[11px] text-(--accent)">next</Pill>}
        </span>
      }
      trailing={
        <span className="font-book flex items-center gap-2 text-[12px]">
          {dated && (
            <span className="hidden gap-2 @2xl:flex">
              <span className="text-muted-foreground w-24 shrink-0 truncate tabular-nums">{dates}</span>
              <span
                className={cn('w-[72px] shrink-0 truncate tabular-nums', (a.daysLeft ?? 0) < 0 ? 'text-(--red)' : 'text-muted-foreground')}
              >
                {left(a.daysLeft)}
              </span>
            </span>
          )}
          <Health a={a} />
          <span className="hidden @4xl:flex">
            <Meter p={a.progress} />
          </span>
          <span
            className="hidden w-28 shrink-0 truncate @4xl:block"
            title={gaps !== null && gaps.gaps.length > 0 ? `Missing ${gaps.gaps.map((g) => GAPS[g] ?? g).join(', ')}` : undefined}
          >
            {gaps === null ? null : gaps.gaps.length > 0 ? (
              <span className="text-(--amber)">missing {gaps.gaps.map((g) => GAPS[g] ?? g).join(', ')}</span>
            ) : (
              <span className="text-(--green)">rubric met</span>
            )}
          </span>
          <span className="flex w-[104px] shrink-0 justify-end" onClick={(e) => e.stopPropagation()}>
            {dispatch}
          </span>
          <span className="w-7 shrink-0" onClick={(e) => e.stopPropagation()}>
            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    label="Open on the Graph"
                    onClick={() =>
                      show('graph', {
                        project,
                        scope: { kind: isProject ? 'project' : 'milestone', id: c.id },
                        level: isProject ? 'milestone' : 'issue',
                      })
                    }
                  >
                    <WorkflowIcon />
                  </IconButton>
                }
              />
              <TooltipContent>Open on the Graph</TooltipContent>
            </Tooltip>
          </span>
        </span>
      }
    />
  );
}

const NONE: Container[] = [];
const CLOSED = new Set(['completed', 'canceled']);

/** A milestone's Dispatch, in the order its tasks block each other. */
function Send(p: { project: string; milestone: string; progress: MilestoneProgress | undefined; onChanged: () => void }) {
  return p.progress ? <MilestoneDispatch {...p} /> : null;
}

export default function Projects() {
  const frame = useFrame();
  const projects = useProjects();
  const args = usePanelArgs<Args>('projects');
  const [projectId, setProjectId] = useState<string | null>(() => args.project ?? saved(null));
  useEffect(() => {
    if (args.project !== undefined) setProjectId(args.project);
  }, [args]);
  const project: Project | undefined = projects.find((p) => p.id === projectId || p.name === projectId) ?? projects[0];
  const pid = project?.id ?? null;
  const { data, error } = usePlanning(pid, args.today ?? null);

  const pick = (id: string) => {
    setProjectId(id);
    try {
      localStorage.setItem('projects.project', id);
    } catch {}
  };

  const view = useMemo(() => {
    if (data === null) return null;
    const containers = data.progress.containers;
    const gaps = new Map(data.rubric.milestones.map((m) => [m.id, m.rubric]));
    const projs = containers.filter((c) => c.kind === 'project');
    const risky = projs.filter(
      (c) =>
        RISKY.has(c.assessment.status) ||
        containers.some((m) => m.project === c.id && RISKY.has(m.assessment.status))
    ).length;
    const groups = [
      ...containers
        .filter((c) => c.kind === 'initiative')
        .map((i) => ({ id: i.id as string | null, title: i.title, open: !CLOSED.has(i.state) })),
      { id: null, title: 'No initiative', open: false },
    ]
      .map((i) => ({ ...i, projects: projs.filter((p) => (p.initiative ?? null) === i.id) }))
      // An open initiative shows before it has projects, as Linear shows it.
      .filter((g) => g.projects.length > 0 || g.open);
    const milestonesOf = (id: string | null) =>
      containers.filter((c) => c.kind === 'milestone' && (c.project ?? null) === id);
    const dated = containers.some((c) => c.kind !== 'initiative' && (c.start || c.due));
    return { gaps, projs, risky, groups, milestonesOf, dated };
  }, [data]);

  const all = useTasks();
  const mine = useMemo(() => all.filter((t) => t.project === pid), [all, pid]);
  const places = useMemo(() => openByPlace(mine), [mine]);
  const [folded, fold] = useFolded();
  // The page top to bottom: each board project with its milestones, then the
  // milestones in no project, then the tasks in neither.
  const loose = view?.milestonesOf(null) ?? NONE;
  const order = useMemo(() => {
    if (view === null) return [];
    const shown = (id: string | null) => (folded.has(id ?? 'none') ? [] : (places.get(id) ?? []));
    return [
      ...view.groups.flatMap((g) =>
        g.projects.flatMap((p) => (folded.has(p.id) ? [] : [...view.milestonesOf(p.id).flatMap((m) => shown(m.id)), ...shown(p.id)]))
      ),
      ...view.milestonesOf(null).flatMap((m) => shown(m.id)),
      ...shown(null),
    ].map(uid);
  }, [view, places, folded]);
  const select = useRowSelect(mine, order);
  const milestones = useMemo(
    () => (data?.progress.containers ?? []).filter((c) => c.kind === 'milestone' && places.has(c.id)).map((c) => c.id),
    [data, places]
  );
  const { progress, reload } = useMilestoneProgress(pid, milestones);
  const idsIn = (id: string | null) => (places.get(id) ?? []).map(uid);
  const tasksIn = (id: string | null, depth: 0 | 1 | 2) =>
    folded.has(id ?? 'none')
      ? null
      : (places.get(id) ?? []).map((t: Task) => <TaskRow key={t.id} task={t} depth={depth} select={select} />);
  const milestone = (m: Container, nested: boolean) => (
    <div key={m.id} className="flex flex-col">
      <Row
        c={m}
        project={pid ?? ''}
        dated={view?.dated ?? false}
        nested={nested}
        gaps={view?.gaps.get(m.id) ?? m.assessment.rubric ?? null}
        select={select}
        under={idsIn(m.id)}
        folded={folded.has(m.id)}
        onFold={() => fold(m.id)}
        dispatch={<Send project={pid ?? ''} milestone={m.id} progress={progress.get(m.id)} onChanged={reload} />}
      />
      {tasksIn(m.id, nested ? 2 : 1)}
    </div>
  );
  const unplaced = idsIn(null);

  const warnings = data?.audit.warnings ?? [];

  return (
    <div className="@container flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title={projects.length === 0 ? 'Projects' : undefined}>
        {projects.length > 0 && (
          <>
            <Select value={pid ?? ''} onValueChange={(v) => v && pick(v)}>
              <SelectTrigger size="sm" aria-label="Project" className="font-medium">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {projects.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name || 'Unnamed project'}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {view !== null && data !== null && (
              <span className="text-muted-foreground font-book text-[12px] tabular-nums">
                {view.projs.length > 0 &&
                  `${view.projs.length} ${view.projs.length === 1 ? 'project' : 'projects'} · ${view.risky} at risk · `}
                {day(data.progress.today)}
              </span>
            )}
            <div data-tauri-drag-region className="h-full flex-1" />
            {project?.path && (
              <Button size="sm" variant="ghost" onClick={() => show('scripts', { project: project.id })}>
                <PlayIcon /> Scripts
              </Button>
            )}
          </>
        )}
      </PanelHeader>
      {projects.length === 0 ? (
        <NoProjects />
      ) : view === null ? (
        error !== null ? <Empty className="m-auto">{error}</Empty> : null
      ) : (
        // Beside a narrow list, Warnings would squeeze out the titles: it goes below.
        <div className="flex min-h-0 flex-1 flex-col @5xl:flex-row">
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            <div role="list" aria-label="Projects" className="@container min-h-0 flex-1 overflow-y-auto px-1.5 pb-16">
              {view.groups.length === 0 && loose.length === 0 && unplaced.length === 0 && (
                <Empty className="mt-2">Nothing planned.</Empty>
              )}
              {view.groups.map((g) => (
                <div key={g.id ?? 'none'} className="mb-2 flex flex-col">
                  <GroupHeader
                    className="h-8"
                    name={
                      g.id !== null ? (
                        <TextButton className="text-inherit" onClick={() => pid !== null && open(pid, g.id!)}>
                          {g.title}
                        </TextButton>
                      ) : (
                        g.title
                      )
                    }
                    count={g.projects.length}
                    actions={
                      g.id !== null ? (
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <IconButton
                                label="Open on the Graph"
                                onClick={() =>
                                  show('graph', { project: pid, scope: { kind: 'initiative', id: g.id }, level: 'project' })
                                }
                              >
                                <WorkflowIcon />
                              </IconButton>
                            }
                          />
                          <TooltipContent>Open on the Graph</TooltipContent>
                        </Tooltip>
                      ) : undefined
                    }
                  />
                  {g.projects.map((p) => (
                    <div key={p.id} className="flex flex-col">
                      <Row
                        c={p}
                        project={pid ?? ''}
                        dated={view.dated}
                        gaps={null}
                        select={select}
                        under={[...view.milestonesOf(p.id).flatMap((m) => idsIn(m.id)), ...idsIn(p.id)]}
                        folded={folded.has(p.id)}
                        onFold={() => fold(p.id)}
                      />
                      {!folded.has(p.id) && view.milestonesOf(p.id).map((m) => milestone(m, true))}
                      {tasksIn(p.id, 1)}
                    </div>
                  ))}
                </div>
              ))}
              {loose.length > 0 && (
                <div className="mb-2 flex flex-col">
                  {view.projs.length > 0 && <GroupHeader className="h-8" name="No project" count={loose.length} />}
                  {loose.map((m) => milestone(m, false))}
                </div>
              )}
              {unplaced.length > 0 && (
                <div className="mb-2 flex flex-col">
                  <GroupHeader
                    className="h-8"
                    icon={<GroupBox select={select} ids={unplaced} label="Select tasks in no milestone" />}
                    name="No milestone"
                    count={unplaced.length}
                    collapsed={folded.has('none')}
                    onToggle={() => fold('none')}
                  />
                  {tasksIn(null, 0)}
                </div>
              )}
            </div>
            <SelectionBar store={select.store} selected={select.selected} />
          </div>
          <aside aria-label="Warnings" className="max-h-48 shrink-0 overflow-y-auto border-t border-(--border-subtle) px-1.5 pb-2 @5xl:max-h-none @5xl:w-72 @5xl:border-t-0 @5xl:border-l">
            <h2 className="text-muted-foreground flex h-8 items-center gap-1.5 px-1.5 text-[11px] font-medium">
              Warnings
              {warnings.length > 0 && <span className="text-(--text-ghost) tabular-nums">{warnings.length}</span>}
            </h2>
            {warnings.length === 0 ? (
              <Empty>No risks.</Empty>
            ) : (
              <ul className="flex flex-col gap-0.5">
                {warnings.map((w, i) => (
                  <li key={`${w.kind}-${w.subject}-${i}`}>
                    <button
                      type="button"
                      onClick={() => pid !== null && open(pid, w.subject)}
                      className="hover:bg-surface-hover flex w-full flex-col gap-0.5 rounded-control px-1.5 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span className="flex items-center gap-1.5 text-[11px]">
                        <span
                          aria-hidden
                          className="size-1.5 shrink-0 rounded-full"
                          style={{ background: w.severity === 'risk' ? 'var(--red)' : 'var(--amber)' }}
                        />
                        <span style={{ color: w.severity === 'risk' ? 'var(--red)' : 'var(--amber)' }}>
                          {WARNINGS[w.kind] ?? w.kind}
                        </span>
                        <span className="text-muted-foreground">{w.severity}</span>
                      </span>
                      <span className="truncate text-[12.5px] font-medium">{w.title}</span>
                      <span className="text-muted-foreground font-book line-clamp-2 text-[12px] leading-snug">{w.detail}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
