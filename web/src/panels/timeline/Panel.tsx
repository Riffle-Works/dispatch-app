// Timeline: a lane per open project, grouped by initiative, with a bar per
// milestone across a date axis and today's line (`planning.timeline`). Bars
// take their standing's colour and say it in words; banners name projects with
// no lead and milestones with no date. Click a bar or a lane to open it.
// Same data and words as defaults/mods/timeline.
// `show('timeline', {project, today})` opens it on any.
import { TriangleAlertIcon } from 'lucide-react';
import { memo, type CSSProperties, useEffect, useMemo, useRef } from 'react';

import { Empty } from '@/components/Empty';
import {
  day,
  health,
  HEALTH,
  monthName,
  openTask,
  person as name,
  ProjectSelect,
  type Standing,
  usePlanning,
  useProjectPick,
} from '@/components/planning';
import type { CoreMethods } from '@/core/methods.gen';
import { useCoreState } from '@/core/store';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { Button } from '@/ui/button';

type Timeline = CoreMethods['planning.timeline']['result'];
type Lane = Timeline['groups'][number]['lanes'][number];
type BarData = Lane['bars'][number];
type Args = { project?: string; today?: string };

const BLOCKS: Record<string, string> = { no_lead: 'no lead', next_milestone_invalid: 'next milestone incomplete' };
const LEGEND: Standing[] = ['on_track', 'at_risk', 'overdue', 'unscheduled'];
const DAY_MS = 86400000;
const DAY_W = 16; // px per day
const LABEL_W = 240;

const ms = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default function TimelinePanel() {
  const args = usePanelArgs<Args>('timeline');
  const frame = useFrame();
  const core = useCoreState();
  const { projects, project, pick } = useProjectPick('timeline', args.project);
  const id = project?.id ?? null;
  const { data: d, error } = usePlanning(
    'planning.timeline',
    id === null ? null : { project: id, ...(args.today ? { today: args.today } : {}) }
  );
  const scroller = useRef<HTMLDivElement>(null);

  const facts = useMemo(() => {
    if (!d) return null;
    const lanes = d.groups.flatMap((g) => g.lanes);
    const titles = new Map<string, string>();
    for (const l of lanes) {
      if (l.project) titles.set(l.project, l.title);
      for (const b of [...l.bars, ...l.undated]) titles.set(b.milestone, b.title);
    }
    const bars = lanes.reduce((n, l) => n + l.bars.length + l.undated.length, 0);
    const start = ms(d.windowStart);
    const days = Math.round((ms(d.windowEnd) - start) / DAY_MS) + 1;
    return { lanes, titles, bars, start, days };
  }, [d]);

  const toToday = () => {
    if (!d || !facts || !scroller.current) return;
    const x = ((ms(d.today) - facts.start) / DAY_MS) * DAY_W;
    scroller.current.scrollTo({ left: Math.max(0, x - 21 * DAY_W) });
  };
  // Starts on today, once per project.
  const scrolledFor = useRef<string | null>(null);
  useEffect(() => {
    if (d && id !== null && scrolledFor.current !== id) {
      scrolledFor.current = id;
      toToday();
    }
  });

  const notReady =
    core.state !== 'connected'
      ? 'The timeline appears once a core is connected.'
      : projects.length === 0
        ? 'No projects yet. Add one with dispatch-core project add <folder>.'
        : error !== null && d === null
          ? `The timeline could not be read: ${error}`
          : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title="Timeline">
        {project && <ProjectSelect projects={projects} value={project.id} onChange={pick} />}
        {d && facts && (
          <span className="text-muted-foreground font-book truncate text-[12px] tabular-nums">
            {plural(facts.lanes.length, 'project')} · {plural(facts.bars, 'milestone')} · {day(d.windowStart)} –{' '}
            {day(d.windowEnd)}
          </span>
        )}
        <div data-tauri-drag-region className="h-full flex-1" />
        <span className="text-muted-foreground font-book hidden items-center gap-3 text-[12px] lg:flex">
          {LEGEND.map((s) => (
            <span key={s} className="flex items-center gap-1">
              <span className="size-2 rounded-[2px]" style={{ background: HEALTH[s][1] }} />
              {HEALTH[s][0]}
            </span>
          ))}
        </span>
        {d && (
          <Button size="sm" variant="ghost" data-bench="today" onClick={toToday}>
            Today
          </Button>
        )}
      </PanelHeader>
      {notReady !== null ? (
        <Empty className="m-auto">{notReady}</Empty>
      ) : !d || !facts ? null : (
        <>
          <Banners d={d} titles={facts.titles} />
          {facts.lanes.length === 0 ? (
            <Empty className="px-3.5 py-3">No open projects. A task of kind project with dated milestones shows here.</Empty>
          ) : (
            <div ref={scroller} data-bench="timeline-axis" className="border-border-subtle min-h-0 flex-1 overflow-auto border-t">
              <Chart d={d} start={facts.start} days={facts.days} project={id!} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** What the timeline cannot place or plan, as one quiet line. */
function Banners({ d, titles }: { d: Timeline; titles: Map<string, string> }) {
  const b = d.banners;
  const items: [string, string][] = [];
  const t = (x: string) => titles.get(x) ?? x;
  if (b.projectsWithoutLead.length) items.push(['No lead', b.projectsWithoutLead.map(t).join(', ')]);
  if (b.milestonesWithoutDate.length) items.push(['No target date', b.milestonesWithoutDate.map(t).join(', ')]);
  const blocked = b.blockedProjects.filter((p) => p.reason !== 'no_lead');
  if (blocked.length)
    items.push(['Allocation blocked', blocked.map((p) => `${t(p.project)}: ${BLOCKS[p.reason] ?? p.reason}`).join(' · ')]);
  if (b.unplanned) items.push(['In no milestone', plural(b.unplanned, 'open task')]);
  if (items.length === 0) return null;
  return (
    <div className="flex h-8 shrink-0 items-center gap-4 overflow-hidden px-3.5 text-[12px]">
      {items.map(([label, what]) => (
        <span key={label} className="flex min-w-0 items-center gap-1.5" title={`${label}: ${what}`}>
          <TriangleAlertIcon className="size-3 shrink-0 text-(--amber)" />
          <span className="shrink-0 font-medium text-(--amber)">{label}</span>
          <span className="text-muted-foreground font-book truncate">{what}</span>
        </span>
      ))}
    </div>
  );
}

/** The axis, the lanes and today's line. Labels stick to the left, the axis to the top. */
const Chart = memo(function Chart({ d, start, days, project }: { d: Timeline; start: number; days: number; project: string }) {
  const width = days * DAY_W;
  const x = (s: string) => ((ms(s) - start) / DAY_MS) * DAY_W;
  const todayX = x(d.today);
  // Weekends and each Monday's hairline as one week-wide tile starting on a
  // Monday, not a div per day.
  const toMon = ((1 - new Date(start).getUTCDay() + 7) % 7) * DAY_W;
  const W = 7 * DAY_W;
  const grid: CSSProperties = {
    width,
    backgroundImage: `linear-gradient(to right, var(--border-subtle) 0 1px, transparent 1px ${5 * DAY_W}px, color-mix(in oklab, var(--foreground) 4%, transparent) ${5 * DAY_W}px ${W}px)`,
    backgroundSize: `${W}px 100%`,
    backgroundPosition: `${toMon}px 0`,
  };
  const months: { x: number; label: string }[] = [];
  const mondays: { x: number; label: string; today: boolean }[] = [];
  for (let i = 0; i < days; i++) {
    const date = new Date(start + i * DAY_MS);
    if (date.getUTCDate() === 1 || (i === 0 && date.getUTCDate() < 24))
      months.push({ x: i * DAY_W, label: `${monthName(date.getUTCMonth())} ${date.getUTCFullYear()}` });
    if (date.getUTCDay() === 1)
      mondays.push({ x: i * DAY_W, label: String(date.getUTCDate()), today: date.toISOString().slice(0, 10) === d.today });
  }
  return (
    <div className="relative min-h-full" style={{ width: LABEL_W + width }}>
      {/* The axis, over the lanes when they scroll. */}
      <div className="bg-background border-border-subtle sticky top-0 z-20 flex h-12 border-b">
        <div
          className="bg-background border-border-subtle text-muted-foreground sticky left-0 z-10 flex shrink-0 items-end border-r px-3.5 pb-1.5 text-[11px] font-medium"
          style={{ width: LABEL_W }}
        >
          Project
        </div>
        <div className="relative shrink-0" style={{ width }}>
          {months.map((m) => (
            <span key={m.x} className="absolute top-1.5 pl-1 text-[11px] font-medium text-(--text-secondary)" style={{ left: m.x }}>
              {m.label}
            </span>
          ))}
          {mondays.map((m) => (
            <span
              key={m.x}
              className={cn('font-book absolute bottom-1.5 pl-1 text-[11px] tabular-nums', m.today ? 'text-(--accent)' : 'text-muted-foreground')}
              style={{ left: m.x }}
            >
              {m.label}
            </span>
          ))}
          <span
            className="absolute top-1 rounded-[4px] bg-(--accent) px-1 text-[11px] font-medium text-white tabular-nums"
            style={{ left: todayX, transform: 'translateX(-50%)' }}
          >
            {day(d.today)}
          </span>
        </div>
      </div>
      <div className="relative">
        {/* Weekends, Mondays and today, behind the bars. */}
        <div aria-hidden className="pointer-events-none absolute inset-y-0" style={{ left: LABEL_W, ...grid }}>
          <div className="absolute inset-y-0 w-px bg-(--accent)" style={{ left: todayX }} />
        </div>
        {d.groups.map((g) => (
          <div key={g.initiative ?? 'none'}>
            <div className="flex h-7">
              <div
                className="bg-background text-muted-foreground border-border-subtle sticky left-0 z-10 flex shrink-0 items-center border-r px-3.5 text-[11px] font-medium"
                style={{ width: LABEL_W }}
              >
                {g.title ?? 'No initiative'}
              </div>
            </div>
            {g.lanes.map((l) => (
              <LaneRow key={l.project ?? l.title} l={l} x={x} todayX={todayX} project={project} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
});

const LaneRow = memo(function LaneRow({
  l,
  x,
  todayX,
  project,
}: {
  l: Lane;
  x: (s: string) => number;
  todayX: number;
  project: string;
}) {
  // A bar covers its due day; one starting on another's due day starts the day after.
  const ends = new Set(l.bars.map((b) => b.end));
  // Undated milestones go after today and after the lane's last bar, so they never cover one.
  const lastEnd = l.bars.reduce((m, b) => {
    const days = Math.max(1, (ms(b.end ?? b.start) - ms(b.start)) / DAY_MS + 1);
    return Math.max(m, x(b.start) + Math.max(days * DAY_W - 2, 132));
  }, todayX);
  return (
    <div className="group/lane flex h-9">
      <button
        type="button"
        disabled={!l.project}
        onClick={() => l.project && openTask(project, l.project)}
        className="bg-background hover:bg-surface-hover border-border-subtle sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r px-3.5 text-left"
        style={{ width: LABEL_W }}
      >
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{l.title}</span>
        <span
          className={cn('font-book max-w-24 shrink-0 truncate text-[12px]', l.lead ? 'text-muted-foreground' : 'text-(--amber)')}
          title={`${l.lead ? name(l.lead) : 'no lead'} · ${l.status ?? ''}${l.active ? '' : ' · inactive'}`}
        >
          {l.lead ? name(l.lead) : 'no lead'}
        </span>
      </button>
      <div className="relative flex-1">
        {l.start && l.end && (
          <span
            className="bg-border absolute bottom-1 h-px"
            style={{ left: x(l.start), width: ((ms(l.end) - ms(l.start)) / DAY_MS + 1) * DAY_W }}
          />
        )}
        {l.bars.map((b, i) => {
          const skip = ends.has(b.start) ? 1 : 0;
          const n = Math.max(1, (ms(b.end ?? b.start) - ms(b.start)) / DAY_MS + 1 - skip);
          const left = x(b.start) + skip * DAY_W;
          // Short bars get room for their words, but never over the next bar.
          const next = l.bars[i + 1];
          const room = next ? x(next.start) + (ends.has(next.start) ? DAY_W : 0) - left - 2 : Infinity;
          return (
            <MilestoneBar
              key={b.milestone}
              b={b}
              left={left}
              width={Math.max(n * DAY_W - 2, Math.min(132, room))}
              dated
              project={project}
            />
          );
        })}
        {l.undated.map((b, i) => (
          <MilestoneBar key={b.milestone} b={b} left={lastEnd + 8 + i * 196} width={188} dated={false} project={project} />
        ))}
      </div>
    </div>
  );
});

function MilestoneBar({
  b,
  left,
  width,
  dated,
  project,
}: {
  b: BarData;
  left: number;
  width: number;
  dated: boolean;
  project: string;
}) {
  const [words, color] = health(b.status);
  const p = b.progress;
  return (
    <button
      type="button"
      data-bench="bar"
      onClick={() => openTask(project, b.milestone)}
      title={`${b.title}: ${words}${b.end ? `, due ${day(b.end)}` : ''}, ${p.completed}/${p.scope} done`}
      className={cn(
        'absolute top-1.5 flex h-6 items-center gap-1.5 overflow-hidden rounded-[6px] border px-2 text-[12px] transition-colors hover:brightness-95',
        !dated && 'border-dashed'
      )}
      style={{
        left,
        width,
        background: `color-mix(in oklab, ${color} 14%, var(--background))`,
        borderColor: b.isNext ? color : `color-mix(in oklab, ${color} 40%, transparent)`,
      }}
    >
      <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: color }} />
      <span className={cn('min-w-0 flex-1 truncate text-left', b.isNext ? 'font-semibold' : 'font-medium')}>{b.title}</span>
      {/* A narrow bar keeps its title; the tooltip still says the rest. */}
      {width >= 150 && (
        <span className="font-book shrink-0" style={{ color }}>
          {dated ? words : 'no date'}
        </span>
      )}
      {width >= 100 && (
        <span className="text-muted-foreground font-book shrink-0 tabular-nums">
          {p.completed}/{p.scope}
        </span>
      )}
    </button>
  );
}
