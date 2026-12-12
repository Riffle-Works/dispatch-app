// The chart's side column (Vadim's ChartInspector, on the kit): with nothing
// selected, how to read the chart and the lists worth starting from; with a
// task, what it waits on and unblocks (direct links listed, the transitive
// reach counted); with a card, its neighbours and the task waits behind each
// line; with a line or a highlight, its tasks.
import type { ReactNode } from 'react';

import { StatusGlyph } from '@/components/task-glyphs';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import { Kbd } from '@/ui/kbd';
import { Pill } from '@/ui/ai/pill';

import { TraceSwatch } from './ChartCanvas';
import { type ChartModel, type ChartTask, type ChartUnit, type ContainerStatus, traceChart } from './model';
import { article, capital, CHART_STATE, HEALTH, shortDate } from './tones';

// How many rows a list shows before folding the rest into "+N more".
const LIST_LIMIT = 8;

function Frame({
  kicker,
  title,
  meta,
  children,
  actions,
}: {
  kicker: ReactNode;
  title: ReactNode;
  meta?: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="flex flex-col gap-1">
        <span className="text-muted-foreground truncate text-[11px] font-medium">{kicker}</span>
        <h2 className="text-[14px] leading-snug font-semibold text-(--text-primary)">{title}</h2>
        {meta !== undefined && <div className="mt-1 flex flex-wrap gap-1">{meta}</div>}
      </div>
      {actions !== undefined && <div className="flex flex-wrap gap-1.5">{actions}</div>}
      {children}
    </div>
  );
}

function Section({
  label,
  count,
  dir,
  children,
}: {
  label: string;
  count?: number;
  dir?: 'up' | 'down';
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-0.5">
      <h3 className="text-muted-foreground flex h-6 items-center gap-1.5 text-[11px] font-medium">
        {dir !== undefined && <TraceSwatch dir={dir} />}
        {label}
        {count !== undefined && count > 0 && <span className="text-(--text-ghost) tabular-nums">{count}</span>}
      </h3>
      {children}
    </section>
  );
}

function Hint({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground font-book px-1 text-[12px] leading-snug">{children}</p>;
}

const chip = 'h-5 px-1.5 text-[11px]';

/** A task as a row: status glyph, id, title, and a muted note; a click hands the id back. */
function TaskRow({
  task,
  id,
  note,
  onPick,
}: {
  task: ChartTask | undefined;
  id: string;
  note?: string;
  onPick: (id: string) => void;
}) {
  const body = (
    <>
      {task === undefined ? <span className="size-3.5 shrink-0" /> : <StatusGlyph status={task.status} className="size-3.5" />}
      {task?.key && <span className="text-muted-foreground shrink-0 font-mono text-[10.5px]">{task.key}</span>}
      <span className={cn('min-w-0 flex-1 truncate', task === undefined && 'text-muted-foreground italic')}>
        {task?.title ?? 'Not on this chart'}
      </span>
      {note !== undefined && <span className="text-muted-foreground max-w-[40%] shrink-0 truncate text-[11px] tabular-nums">{note}</span>}
    </>
  );
  const row = 'flex h-7 w-full min-w-0 items-center gap-1.5 rounded-[6px] px-1 text-left text-[12.5px]';
  if (task === undefined) return <li className={row}>{body}</li>;
  return (
    <li>
      <button
        type="button"
        title={task.title}
        className={cn(row, 'hover:bg-surface-control outline-none focus-visible:ring-2 focus-visible:ring-ring')}
        onClick={() => onPick(id)}
      >
        {body}
      </button>
    </li>
  );
}

function TaskList({
  ids,
  chart,
  onPick,
  empty,
  limit = LIST_LIMIT,
  note,
}: {
  ids: readonly string[];
  chart: ChartModel;
  onPick: (id: string) => void;
  empty?: string;
  limit?: number;
  note?: (id: string) => string | undefined;
}) {
  if (ids.length === 0) return empty === undefined ? null : <Hint>{empty}</Hint>;
  const shown = ids.slice(0, limit);
  return (
    <>
      <ul className="flex flex-col">
        {shown.map((id) => (
          <TaskRow key={id} id={id} task={chart.tasks.get(id)} note={note?.(id)} onPick={onPick} />
        ))}
      </ul>
      {ids.length > shown.length && <Hint>+{ids.length - shown.length} more</Hint>}
    </>
  );
}

const up = <span className="text-(--amber)">amber</span>;
const down = <span className="text-(--teal)">teal</span>;

/** With nothing selected: how to read the chart, the headline numbers, and where to start. */
export function InspectorOverview({
  chart,
  cards,
  unit,
  unlinkedHidden,
  onPick,
  onShowUnlinked,
}: {
  chart: ChartModel;
  /** The card levels; false on Issues. */
  cards: boolean;
  unit: ChartUnit | null;
  unlinkedHidden: number;
  onPick: (id: string) => void;
  onShowUnlinked: () => void;
}) {
  const open = [...chart.tasks.values()].filter((t) => t.state !== 'landed').length;
  const facts: [string, number][] = [
    ['Open', open],
    ['Ready', chart.readyNow.length],
    ['In progress', chart.inProgress.length],
    ['Needs you', chart.needsYou.length],
    ['Waits', chart.edges.length],
    ['Longest chain', chart.longestChain.length],
  ];
  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="font-book flex flex-col gap-2 text-[12px] leading-snug text-(--text-secondary)">
        {cards && unit !== null ? (
          <p>
            Click {article(unit.one)} {unit.one} to see its neighbours. Lines turn {up} to the {unit.many} it waits
            on and {down} to the ones it unblocks. The number on a line counts the task waits behind it; click it to
            list them.{unit.drill !== undefined && ` Double-click ${article(unit.one)} ${unit.one} to go into it.`}
          </p>
        ) : (
          <p>
            Click a task to trace it. Lines turn {up} back through everything it waits on and {down} forward through
            everything it unblocks. Double-click a task to open it.
          </p>
        )}
        <p className="text-muted-foreground flex flex-wrap items-center gap-1 text-[11px]">
          <Kbd>/</Kbd> find · <Kbd>Esc</Kbd> clear · <Kbd>0</Kbd> fit · <Kbd>+</Kbd> <Kbd>−</Kbd> zoom
        </p>
      </div>
      <dl className="grid grid-cols-3 gap-x-2 gap-y-2">
        {facts.map(([label, n]) => (
          <div key={label} className="flex flex-col">
            <dt className="text-muted-foreground truncate text-[11px]">{label}</dt>
            <dd className="text-[15px] font-semibold tabular-nums">{n}</dd>
          </div>
        ))}
      </dl>
      <Section label="Longest open chain" count={chart.longestChain.length}>
        <TaskList
          ids={chart.longestChain}
          chart={chart}
          onPick={onPick}
          empty="No open task waits on another."
          limit={12}
          note={(id) => `${chart.longestChain.indexOf(id) + 1}`}
        />
      </Section>
      <Section label="Ready to start" count={chart.readyNow.length}>
        <TaskList
          ids={chart.readyNow}
          chart={chart}
          onPick={onPick}
          empty="Nothing is ready: every open task waits on something or is a draft."
        />
      </Section>
      {chart.needsYou.length > 0 && (
        <Section label="Needs you" count={chart.needsYou.length}>
          <TaskList ids={chart.needsYou} chart={chart} onPick={onPick} />
        </Section>
      )}
      {!cards && unlinkedHidden > 0 && (
        <Section label="Not on the chart" count={unlinkedHidden}>
          <Hint>Open tasks with no waits either way are left off so the chains stay readable.</Hint>
          <div className="pt-1">
            <Button size="xs" variant="secondary" onClick={onShowUnlinked}>
              Show unlinked tasks
            </Button>
          </div>
        </Section>
      )}
    </div>
  );
}

/** A selected task: where it sits, its state, what it waits on and what it unblocks. */
export function TaskInspector({
  chart,
  id,
  onPick,
  onFitChain,
  onOpen,
  onClear,
}: {
  chart: ChartModel;
  id: string;
  onPick: (id: string) => void;
  onFitChain: (ids: ReadonlySet<string>) => void;
  onOpen: (id: string) => void;
  onClear: () => void;
}) {
  const task = chart.tasks.get(id);
  if (task === undefined) return null;
  const upstream = traceChart(chart, id, 'up');
  const downstream = traceChart(chart, id, 'down');
  const blockers = chart.blockersOf.get(id) ?? [];
  const dependents = chart.dependentsOf.get(id) ?? [];
  const hidden = chart.hiddenBlockersOf.get(id) ?? [];
  const openUp = [...upstream].filter((x) => chart.tasks.get(x)?.state !== 'landed').length;
  return (
    <Frame
      kicker={task.milestoneTitle}
      title={
        <>
          {task.key && <span className="text-muted-foreground font-mono text-[12px] font-normal">{task.key}</span>} {task.title}
        </>
      }
      meta={
        <>
          <Pill className={chip}>{CHART_STATE[task.state]}</Pill>
          {task.status.toLowerCase() !== CHART_STATE[task.state].toLowerCase() && <Pill className={chip}>{task.status}</Pill>}
          {task.assignee !== null && task.assignee !== '' && task.assignee !== 'none' && (
            <Pill className={chip}>{task.assignee.replace(/^human:/, '')}</Pill>
          )}
          {task.estimate !== null && <Pill className={chip}>{task.estimate} pt</Pill>}
        </>
      }
      actions={
        <>
          <Button size="xs" onClick={() => onOpen(id)}>
            Open task
          </Button>
          <Button size="xs" variant="secondary" onClick={() => onFitChain(new Set([...upstream, ...downstream, id]))}>
            Fit its chain
          </Button>
          <Button size="xs" variant="ghost" onClick={onClear}>
            Clear
          </Button>
        </>
      }
    >
      <Section label="Waits on" count={blockers.length} dir="up">
        <TaskList
          ids={blockers}
          chart={chart}
          onPick={onPick}
          empty={
            hidden.length > 0
              ? undefined
              : task.state === 'landed'
                ? 'Nothing.'
                : 'Nothing. It can start whenever someone picks it up.'
          }
        />
        {hidden.length > 0 && <Hint>Also waits on {hidden.join(', ')}, outside this view.</Hint>}
        {upstream.size > blockers.length && (
          <Hint>
            {upstream.size} tasks upstream in all, {openUp} still open.
          </Hint>
        )}
      </Section>
      <Section label="Unblocks" count={dependents.length} dir="down">
        <TaskList ids={dependents} chart={chart} onPick={onPick} empty="Nothing waits on it." />
        {downstream.size > dependents.length && <Hint>{downstream.size} tasks downstream in all.</Hint>}
      </Section>
    </Frame>
  );
}

type Pairs = ReadonlyMap<string, readonly (readonly [string, string])[]>;

/** Blocker → blocked pairs behind a card line, each a way onto the Issues chart. */
function PairList({
  pairs,
  chart,
  onPick,
}: {
  pairs: readonly (readonly [string, string])[];
  chart: ChartModel;
  onPick: (id: string) => void;
}) {
  if (pairs.length === 0) return null;
  return (
    <ul className="flex flex-col pl-2">
      {pairs.map(([from, to]) => (
        <TaskRow key={`${from}\u0000${to}`} id={to} task={chart.tasks.get(to)} note={`waits on ${from}`} onPick={onPick} />
      ))}
    </ul>
  );
}

/** A selected card: progress, the cards on either side with the task waits behind each line,
 * and its tasks. */
export function CardInspector({
  chart,
  pairs,
  id,
  title,
  status,
  dueDate,
  waitsOn,
  unblocks,
  taskIds,
  unit,
  onPick,
  onPickCard,
  onOpen,
  onDrill,
  onClear,
}: {
  chart: ChartModel;
  pairs: Pairs;
  id: string;
  title: string;
  status: ContainerStatus;
  dueDate: string | null;
  waitsOn: readonly { id: string; title: string }[];
  unblocks: readonly { id: string; title: string }[];
  taskIds: readonly string[];
  unit: ChartUnit;
  onPick: (id: string) => void;
  onPickCard: (id: string) => void;
  onOpen: ((id: string) => void) | null;
  onDrill: (id: string) => void;
  onClear: () => void;
}) {
  const links = (list: readonly { id: string; title: string }[], dir: 'up' | 'down') =>
    list.map((other) => {
      const behind = pairs.get(dir === 'up' ? `${other.id}\u0000${id}` : `${id}\u0000${other.id}`) ?? [];
      return (
        <div key={other.id} className="flex flex-col">
          <button
            type="button"
            className="hover:bg-surface-control flex h-7 w-full min-w-0 items-center gap-1.5 rounded-[6px] px-1 text-left text-[12.5px] font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => onPickCard(other.id)}
          >
            <span className="min-w-0 flex-1 truncate">{other.title}</span>
            <span className="text-muted-foreground shrink-0 text-[11px] font-normal tabular-nums">
              {behind.length} {behind.length === 1 ? 'wait' : 'waits'}
            </span>
          </button>
          <PairList pairs={behind} chart={chart} onPick={onPick} />
        </div>
      );
    });
  return (
    <Frame
      kicker={capital(unit.one)}
      title={title}
      meta={
        <>
          <Pill className={chip}>
            {status.done}/{status.total} landed
          </Pill>
          <Pill className={chip}>{HEALTH[status.health]}</Pill>
          {dueDate !== null && <Pill className={chip}>due {shortDate(dueDate)}</Pill>}
        </>
      }
      actions={
        <>
          {unit.drill !== undefined && (
            <Button size="xs" onClick={() => onDrill(id)}>
              {unit.drill}
            </Button>
          )}
          {onOpen !== null && (
            <Button size="xs" variant="secondary" onClick={() => onOpen(id)}>
              Open {unit.one}
            </Button>
          )}
          <Button size="xs" variant="ghost" onClick={onClear}>
            Clear
          </Button>
        </>
      }
    >
      <Section label="Waits on" count={waitsOn.length} dir="up">
        {waitsOn.length === 0 ? <Hint>No other {unit.one}.</Hint> : links(waitsOn, 'up')}
      </Section>
      <Section label="Unblocks" count={unblocks.length} dir="down">
        {unblocks.length === 0 ? <Hint>No other {unit.one}.</Hint> : links(unblocks, 'down')}
      </Section>
      <Section label="Tasks" count={taskIds.length}>
        <TaskList ids={taskIds} chart={chart} onPick={onPick} empty="No tasks yet." limit={12} />
      </Section>
    </Frame>
  );
}

/** A selected card line: every task wait it stands for. */
export function LinkInspector({
  chart,
  pairs,
  from,
  to,
  unit,
  onPick,
  onClear,
}: {
  chart: ChartModel;
  pairs: Pairs;
  from: { id: string; title: string };
  to: { id: string; title: string };
  unit: ChartUnit;
  onPick: (id: string) => void;
  onClear: () => void;
}) {
  const behind = pairs.get(`${from.id}\u0000${to.id}`) ?? [];
  return (
    <Frame
      kicker={`${capital(unit.one)} link`}
      title={`${to.title} waits on ${from.title}`}
      actions={
        <Button size="xs" variant="ghost" onClick={onClear}>
          Clear
        </Button>
      }
    >
      <Section label="Task waits" count={behind.length}>
        <PairList pairs={behind} chart={chart} onPick={onPick} />
      </Section>
    </Frame>
  );
}

/** A highlighted set (a preset): what it is and its members. */
export function SetInspector({
  chart,
  label,
  blurb,
  ids,
  onPick,
  onClear,
}: {
  chart: ChartModel;
  label: string;
  blurb: string;
  ids: readonly string[];
  onPick: (id: string) => void;
  onClear: () => void;
}) {
  return (
    <Frame
      kicker="Highlighted"
      title={`${label} · ${ids.length}`}
      actions={
        <Button size="xs" variant="ghost" onClick={onClear}>
          Clear
        </Button>
      }
    >
      <Hint>{blurb}</Hint>
      <TaskList ids={ids} chart={chart} onPick={onPick} empty="Nothing right now." limit={40} />
    </Frame>
  );
}
