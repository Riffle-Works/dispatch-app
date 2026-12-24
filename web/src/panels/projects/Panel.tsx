// Projects: every project and its milestones by initiative, with lead, dates,
// standing and why (`planning.progress`), progress, and each milestone's rubric
// gaps (`planning.rubric`); the planning audit's warnings (`planning.audit`) at
// the side. A row opens the container; its graph icon opens it on the Graph.
// Same data and words as defaults/mods/projects.
// `show('projects', {project, today})` opens it on any project.
import { PlayIcon, WorkflowIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Empty } from '@/components/Empty';
import { call, type Project, useCoreEvent, useProjects } from '@/core/store';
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

function Row({
  c,
  project,
  isProject,
  gaps,
}: {
  c: Container;
  project: string;
  isProject: boolean;
  gaps: Rubric['milestones'][number]['rubric'] | null;
}) {
  const a = c.assessment;
  const dates = c.start || c.due ? `${c.start ? `${day(c.start)} – ` : ''}${c.due ? day(c.due) : 'no date'}` : 'no dates';
  return (
    <ListRow
      role="listitem"
      indent={isProject ? 0 : 1}
      className="h-8 px-2"
      onClick={() => open(project, c.id)}
      title={
        <span className={cn('flex min-w-0 items-center gap-2', !isProject && 'font-normal')}>
          <span className={cn('truncate', isProject && 'font-semibold')}>{c.title}</span>
          {a.isNext && <Pill className="h-5 shrink-0 px-1.5 text-[11px] text-(--accent)">next</Pill>}
        </span>
      }
      trailing={
        <span className="font-book flex items-center gap-2 text-[12px]">
          <span
            className={cn(
              'w-20 shrink-0 truncate',
              isProject && !c.lead ? 'text-(--amber)' : 'text-muted-foreground'
            )}
          >
            {isProject ? (c.lead ? person(c.lead) : 'no lead') : ''}
          </span>
          <span className="text-muted-foreground w-24 shrink-0 truncate tabular-nums">{dates}</span>
          <span
            className={cn('w-[72px] shrink-0 truncate tabular-nums', (a.daysLeft ?? 0) < 0 ? 'text-(--red)' : 'text-muted-foreground')}
          >
            {left(a.daysLeft)}
          </span>
          <Health a={a} />
          <Meter p={a.progress} />
          <span
            className="w-36 shrink-0 truncate"
            title={gaps !== null && gaps.gaps.length > 0 ? `Missing ${gaps.gaps.map((g) => GAPS[g] ?? g).join(', ')}` : undefined}
          >
            {gaps === null ? null : gaps.gaps.length > 0 ? (
              <span className="text-(--amber)">missing {gaps.gaps.map((g) => GAPS[g] ?? g).join(', ')}</span>
            ) : (
              <span className="text-(--green)">rubric met</span>
            )}
          </span>
          <span className="w-7 shrink-0" onClick={(e) => e.stopPropagation()}>
            <Tooltip>
              <TooltipTrigger
                render={
                  <IconButton
                    label="Open on the Graph"
                    className="opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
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
      ...containers.filter((c) => c.kind === 'initiative').map((i) => ({ id: i.id as string | null, title: i.title })),
      { id: null, title: 'No initiative' },
    ]
      .map((i) => ({ ...i, projects: projs.filter((p) => (p.initiative ?? null) === i.id) }))
      .filter((g) => g.projects.length > 0);
    const milestonesOf = (id: string) => containers.filter((c) => c.kind === 'milestone' && c.project === id);
    return { gaps, projs, risky, groups, milestonesOf };
  }, [data]);

  const warnings = data?.audit.warnings ?? [];

  return (
    <div className="flex h-full min-h-0 flex-col">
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
                {view.projs.length} {view.projs.length === 1 ? 'project' : 'projects'} · {view.risky} at risk ·{' '}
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
        <div className="flex min-h-0 flex-1">
          <div role="list" aria-label="Projects" className="min-w-0 flex-1 overflow-y-auto px-1.5 pb-2">
            {view.projs.length === 0 ? (
              <Empty className="mt-2">No projects.</Empty>
            ) : (
              view.groups.map((g) => (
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
                      <Row c={p} project={pid ?? ''} isProject gaps={null} />
                      {view.milestonesOf(p.id).map((m) => (
                        <Row key={m.id} c={m} project={pid ?? ''} isProject={false} gaps={view.gaps.get(m.id) ?? m.assessment.rubric ?? null} />
                      ))}
                    </div>
                  ))}
                </div>
              ))
            )}
          </div>
          <aside aria-label="Warnings" className="w-72 shrink-0 overflow-y-auto border-l border-(--border-subtle) px-1.5 pb-2">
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
