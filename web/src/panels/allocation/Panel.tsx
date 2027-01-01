// Allocation: what applying the plan would do now (`planning.allocation`).
// Each active project's verdict and why one is blocked, the tasks its lead
// would get (from which status to which, the estimate, past capacity or not),
// each person's load against capacity, and Allocate, which applies it
// (`planning.allocate`) after a confirm. The runs applied so far follow
// (`planning.runs`). Same data and words as defaults/mods/allocation.
// `show('allocation', {project, today})` opens it on any.
import { ArrowRightIcon, TriangleAlertIcon } from 'lucide-react';
import { memo, useState } from 'react';

import { ProjectPick } from '@/components/ProjectPick';
import { Empty } from '@/components/Empty';
import {
  day,
  keyCell,
  openTask,
  person as name,
  pts,
  usePlanning,
  useProjectPick,
  useTaskKeys,
} from '@/components/planning';
import { StatusGlyph, statusLabel } from '@/components/task-glyphs';
import type { CoreMethods } from '@/core/methods.gen';
import { call, useCoreState } from '@/core/store';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { RowCell } from '@/ui/ai/columns';
import { GroupHeader } from '@/ui/ai/group-header';
import { ListRow } from '@/ui/ai/list-row';
import { Button } from '@/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

type Plan = CoreMethods['planning.allocation']['result'];
type PlanProject = Plan['projects'][number];
type Action = PlanProject['actions'][number];
type Person = Plan['people'][number];
type RunRecord = CoreMethods['planning.runs']['result']['runs'][number];
type Args = { project?: string; today?: string };

const GAPS: Record<string, string> = {
  no_target_date: 'target date',
  no_done_means: 'done means…',
  no_project_lead: 'project lead',
  no_tasks: 'tasks',
};
/** A project's verdict: its words and colour. */
const OUTCOME: Record<string, [string, string]> = {
  allocate: ['Allocating', 'var(--accent)'],
  blocked: ['Blocked', 'var(--amber)'],
  nothing_to_do: ['Nothing to do', 'var(--text-ghost)'],
  no_open_milestone: ['No open milestone', 'var(--text-ghost)'],
  inactive: ['Inactive', 'var(--text-ghost)'],
};
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Why a project gets nothing, in words. */
function why(p: PlanProject) {
  if (p.blockReason === 'no_lead') return 'Project has no lead, so nothing is assigned';
  if (p.blockReason === 'next_milestone_invalid')
    return `Next milestone is missing: ${p.gaps.map((g) => GAPS[g] ?? g).join(', ')}`;
  if (p.outcome === 'nothing_to_do') return 'Every task in the next milestone has someone';
  if (p.outcome === 'no_open_milestone') return 'No open milestone to work on';
  return p.blockReason ?? '';
}

export default function Allocation() {
  const args = usePanelArgs<Args>('allocation');
  const frame = useFrame();
  const core = useCoreState();
  const { projects, project, pick } = useProjectPick('allocation', args.project);
  const id = project?.id ?? null;
  const today = args.today ? { today: args.today } : {};
  // Bumped after Allocate, so both reads come again even if no event arrives.
  const [ran, setRan] = useState(0);
  const plan = usePlanning('planning.allocation', id === null ? null : { project: id, ...today }, ran);
  const runs = usePlanning('planning.runs', id === null ? null : { project: id, limit: 10 }, ran);
  const [confirming, setConfirming] = useState(false);
  const [applying, setApplying] = useState(false);
  const [said, setSaid] = useState<{ text: string; bad: boolean } | null>(null);

  const p = plan.data;
  const n = p?.totals.actions ?? 0;

  const allocate = async () => {
    if (id === null) return;
    setConfirming(false);
    setApplying(true);
    try {
      const r = await call('planning.allocate', { project: id, ...today });
      setSaid({
        text: `Allocated ${plural(r.assigned, 'task')}${r.failed ? `; ${r.failed} could not be assigned` : ''}`,
        bad: r.failed > 0,
      });
    } catch (e) {
      setSaid({ text: `The allocation was not applied: ${e instanceof Error ? e.message : String(e)}`, bad: true });
    }
    setApplying(false);
    setRan((x) => x + 1);
  };

  const notReady =
    core.state !== 'connected'
      ? 'Waiting for the core…'
      : projects.length === 0
        ? 'No projects.'
        : plan.error !== null && p === null
          ? `The allocation could not be read: ${plan.error}`
          : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Allocation">
        {project && <ProjectPick projects={projects} value={project.id} onChange={(v) => v && pick(v)} />}
        <div data-tauri-drag-region className="h-full flex-1" />
        {said && (
          <span className={cn('font-book truncate text-[12px]', said.bad ? 'text-(--red)' : 'text-muted-foreground')}>
            {said.text}
          </span>
        )}
        {p &&
          (applying ? (
            <span className="text-muted-foreground font-book text-[12px]">Allocating…</span>
          ) : confirming ? (
            <>
              <span className="font-book text-[12px] text-(--text-secondary)">
                Assign {plural(n, 'task')} and comment why?
              </span>
              <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
                Cancel
              </Button>
              <Button size="sm" data-bench="allocate-confirm" onClick={() => void allocate()}>
                Confirm
              </Button>
            </>
          ) : n > 0 ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button size="sm" data-bench="allocate" onClick={() => (setConfirming(true), setSaid(null))}>
                    Allocate {n}
                  </Button>
                }
              />
              <TooltipContent className="max-w-80">
                Each unassigned task in a project&apos;s next milestone goes to the project&apos;s lead and moves out
                of backlog, with a comment saying why. Projects missing a lead, a date or a &quot;Done means&quot; line
                are skipped until they have one.
              </TooltipContent>
            </Tooltip>
          ) : (
            <span className="text-muted-foreground font-book text-[12px]">Nothing to allocate</span>
          ))}
      </PanelHeader>
      {notReady !== null ? (
        <Empty className="m-auto">{notReady}</Empty>
      ) : p === null ? null : (
        <div className="@container min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          <Heading title="Preview" aside="if applied now" />
          {p.projects.length === 0 && <Empty>No active projects.</Empty>}
          {p.projects.map((x) => (
            <ProjectPreview key={x.project} p={x} project={id!} />
          ))}
          <Heading title="People" aside="load if applied" />
          {p.people.length === 0 && <Empty>No one yet.</Empty>}
          {p.people.map((x) => (
            <Load key={x.person} p={x} />
          ))}
          <Heading title="Runs" aside={runs.data ? plural(runs.data.runs.length, 'run') : ''} />
          {runs.data?.runs.length === 0 && (
            <Empty>No runs.</Empty>
          )}
          {runs.data?.runs.map((r) => (
            <RunBlock key={r.id} r={r} project={id!} />
          ))}
        </div>
      )}
    </div>
  );
}

function Heading({ title, aside }: { title: string; aside: string }) {
  return (
    <div className="text-muted-foreground flex h-7 items-center gap-1.5 px-2 pt-2 text-[11px] font-medium">
      {title}
      <span className="font-book">{aside}</span>
    </div>
  );
}

const ProjectPreview = memo(function ProjectPreview({ p, project }: { p: PlanProject; project: string }) {
  const [words, color] = OUTCOME[p.outcome] ?? [p.outcome, 'var(--text-ghost)'];
  const reason = p.outcome !== 'allocate' ? why(p) : '';
  return (
    <div className="pt-1">
      <GroupHeader
        icon={<span aria-hidden className="size-2 rounded-full" style={{ background: color }} />}
        name={
          <button type="button" className="hover:text-foreground truncate text-left" onClick={() => openTask(project, p.project)}>
            {p.title}
          </button>
        }
        count={p.actions.length || undefined}
        actions={
          <span className="font-book flex min-w-0 items-center gap-3 text-[12px]">
            {reason && (
              <span
                className="truncate"
                style={{ color: p.outcome === 'blocked' ? color : 'var(--text-ghost)' }}
              >
                {reason}
              </span>
            )}
            {p.skipped.length > 0 && <span className="text-muted-foreground shrink-0">{p.skipped.length} skipped</span>}
            <span className="w-24 text-right" style={{ color: p.outcome === 'allocate' ? color : undefined }}>
              {words}
            </span>
          </span>
        }
      />
      {p.actions.map((a) => (
        <ActionRow key={a.task} a={a} project={project} />
      ))}
    </div>
  );
});

const ActionRow = memo(function ActionRow({ a, project }: { a: Action; project: string }) {
  const keys = useTaskKeys();
  const to = a.toStatus ?? a.fromStatus;
  return (
    <ListRow
      role="listitem"
      className="h-8 px-2"
      id={keyCell(keys, a.task)}
      status={<StatusGlyph status={a.fromStatus} />}
      title={a.title}
      onClick={() => openTask(project, a.task)}
      trailing={
        <span className="font-book flex items-center gap-3 text-[12px]">
          <RowCell col="move" className="text-muted-foreground hidden w-44 items-center gap-1 @3xl:flex">
            {statusLabel(a.fromStatus)}
            <ArrowRightIcon className="size-3" />
            <StatusGlyph status={to} className="size-3" />
            <span className="text-(--text-secondary)">{statusLabel(to)}</span>
          </RowCell>
          <RowCell col="assignee" className="w-24 text-(--text-secondary)">
            {name(a.assignee)}
          </RowCell>
          <RowCell col="estimate" className={cn('w-12 text-right tabular-nums', a.estimate == null ? 'text-(--text-ghost)' : 'text-muted-foreground')}>
            {a.estimate == null ? '–' : pts(a.estimate)}
          </RowCell>
          <RowCell col="capacity" className="flex w-3 items-center gap-1 @3xl:w-24" title={a.overCapacity ? 'over capacity' : undefined} style={{ color: a.overCapacity ? 'var(--red)' : 'var(--text-ghost)' }}>
            {a.overCapacity && <TriangleAlertIcon className="size-3 shrink-0" />}
            <span className="hidden @3xl:block">{a.overCapacity ? 'over capacity' : 'within'}</span>
          </RowCell>
        </span>
      }
    />
  );
});

/** One person: committed (solid) and planned (soft) points against capacity (the mark). */
const Load = memo(function Load({ p }: { p: Person }) {
  const cap = p.capacity ?? null;
  const scale = Math.max(cap ?? 0, p.planned, 1);
  const share = (v: number) => `${Math.round((Math.min(v, scale) / scale) * 100)}%`;
  const tone = p.over ? 'var(--red)' : 'var(--accent)';
  return (
    <div className="hover:bg-surface-hover rounded-control flex h-8 items-center gap-3 px-2 text-[13px]">
      <span className="w-36 shrink-0 truncate font-medium">{name(p.person)}</span>
      <span className="bg-surface-selected relative h-1.5 min-w-24 flex-1 overflow-hidden rounded-full">
        <span className="absolute inset-y-0 left-0 opacity-35" style={{ width: share(p.planned), background: tone }} />
        <span className="absolute inset-y-0 left-0" style={{ width: share(p.points), background: tone }} />
        {cap !== null && <span className="bg-foreground absolute inset-y-0 w-0.5" style={{ left: share(cap) }} />}
      </span>
      <span
        title={p.unestimated > 0 ? `${plural(p.unestimated, 'task')} without an estimate` : undefined}
        className={cn(
          'font-book w-72 shrink-0 truncate text-right text-[12px] whitespace-nowrap tabular-nums',
          p.over ? 'text-(--red)' : 'text-muted-foreground'
        )}
      >
        {pts(p.points)}
        {p.planned > p.points ? ` + ${pts(p.planned - p.points)} planned` : ''} /{' '}
        {cap === null ? 'no capacity' : pts(cap)}
        {p.over ? ' · over' : ''}
        {p.unestimated > 0 ? ` · ${p.unestimated}?` : ''}
      </span>
    </div>
  );
});

const RunBlock = memo(function RunBlock({ r, project }: { r: RunRecord; project: string }) {
  const keys = useTaskKeys();
  return (
    <div className="pb-1">
      <div className="flex h-7 items-center gap-2.5 px-2 text-[12px]">
        <span className="font-medium tabular-nums">{day(r.day)}</span>
        <span className="text-muted-foreground font-book">{r.trigger}</span>
        <span className="font-book text-(--green)">{r.assigned} assigned</span>
        {r.failed > 0 && <span className="font-book text-(--red)">{r.failed} failed</span>}
        <span className="flex-1" />
        <span className="text-muted-foreground font-book truncate">
          {r.projects.map((v) => `${v.title}: ${v.outcome.replace(/_/g, ' ')}`).join(' · ')}
        </span>
      </div>
      {r.items.map((i) => (
        <ListRow
          key={i.task}
          role="listitem"
          data-columns-row="run"
          className="h-7 px-2 pl-6"
          id={keyCell(keys, i.task)}
          title={<span className="font-normal">{i.title}</span>}
          onClick={() => openTask(project, i.task)}
          trailing={
            <span className="font-book flex items-center gap-2 text-[12px]">
              <RowCell col="assignee" className="text-muted-foreground w-28">
                → {name(i.assignee)}
              </RowCell>
              {r.failed > 0 && (
                <RowCell col="outcome" className="w-24 text-(--red)" title={i.note ?? undefined}>
                  {i.outcome === 'failed' && (i.note ?? 'failed')}
                </RowCell>
              )}
            </span>
          }
        />
      ))}
    </div>
  );
});
