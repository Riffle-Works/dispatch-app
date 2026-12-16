// The chart's two cards (Vadim's ChartNodes): a task, and a container
// (initiative, project or milestone) with its progress bar, counts and what to
// start next. Each card is the node's one control, a native button: a click
// selects (traces), a double-click opens or drills. Memoised with handlers that
// take the id, so a selection re-renders only the cards whose `selected` flips.
import { memo } from 'react';

import { StatusGlyph } from '@/components/task-glyphs';

import s from './chart.module.css';
import { type ChartState, type ChartTask, type ContainerStatus, type Mix, MIX_ORDER } from './model';
import { CELLS, CHART_STATE, HEALTH, shortDate } from './tones';

/** Fixed footprints: the layout needs every box before anything renders. A task card is 8px
 * padding around a 16px id row and two 17px title lines, plus a 16px kicker (and its gap)
 * when cards are not boxed by milestone. A container card is 12px padding around the title
 * row, the bar, the counts and next rows and three 8px gaps; a milestone's adds its Dispatch
 * row under them. */
export const TASK_NODE = { width: 220, height: 68, kicker: 18 };
export const CARD_NODE = { width: 268, height: 112, dispatch: 36 };

/** States with a hue of their own; the rest stay neutral. */
const HUED = new Set<ChartState>(['need-you', 'failed', 'working', 'review', 'landing']);
const hue = (state: ChartState) => (HUED.has(state) ? '' : undefined);

/** A legend swatch: a tiny card in the state's own ring and fill. */
export function StateSwatch({ state }: { state: ChartState }) {
  return <span aria-hidden className={s.swatch} data-state={state} data-hue={hue(state)} />;
}

export const TaskChartNode = memo(function TaskChartNode({
  task,
  showMilestone,
  selected,
  onSelect,
  onOpen,
}: {
  task: ChartTask;
  showMilestone: boolean;
  selected: boolean;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const label = CHART_STATE[task.state];
  return (
    <button
      type="button"
      data-testid="chart-task"
      data-kind="task"
      data-state={task.state}
      data-hue={hue(task.state)}
      data-selected={selected ? '' : undefined}
      aria-label={`${task.key ? `${task.key} ` : ''}${task.title}, ${label}`}
      aria-current={selected || undefined}
      title={task.title}
      className={s.card}
      onClick={() => onSelect(task.id)}
      onDoubleClick={() => onOpen(task.id)}
    >
      {showMilestone && <span className={s.kicker}>{task.milestoneTitle}</span>}
      <span className={s.idRow}>
        <StatusGlyph status={task.status} className="size-3.5" />
        {task.key && <span className={s.id}>{task.key}</span>}
        <span className={s.stateWord}>{label}</span>
      </span>
      <span className={s.title}>{task.title}</span>
    </button>
  );
});

// Each bar segment's words and the state whose hue it takes.
const MIX: Record<keyof Mix, { label: string; state?: ChartState }> = {
  landed: { label: 'landed' },
  landing: { label: 'landing', state: 'landing' },
  review: { label: 'in review', state: 'review' },
  working: { label: 'working', state: 'working' },
  needYou: { label: 'need you', state: 'need-you' },
  failed: { label: 'failed', state: 'failed' },
  ready: { label: 'ready' },
  waiting: { label: 'draft or blocked' },
};

/** The bar: one segment per state, sized by its task count, landed first. */
function MixBar({ mix }: { mix: Mix }) {
  return (
    <span className={s.mix}>
      {MIX_ORDER.map((key) =>
        mix[key] === 0 ? null : (
          <span
            key={key}
            data-mix={key}
            data-state={MIX[key].state}
            title={`${mix[key]} ${MIX[key].label}`}
            className={s.mixSegment}
            style={{ flexGrow: mix[key] }}
          />
        )
      )}
    </span>
  );
}

export const CardChartNode = memo(function CardChartNode({
  id,
  title,
  status,
  mix,
  next,
  openCount,
  dueDate,
  selected,
  onSelect,
  onOpen,
}: {
  id: string;
  title: string;
  status: ContainerStatus;
  mix: Mix;
  next: ChartTask | null;
  openCount: number;
  dueDate: string | null;
  selected: boolean;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const pct = status.total === 0 ? 0 : Math.round((status.done / status.total) * 100);
  const finished = status.total > 0 && status.done === status.total;
  return (
    <button
      type="button"
      data-testid="chart-card"
      data-kind="container"
      data-attention={status.health === 'attention' ? '' : undefined}
      data-finished={finished ? '' : undefined}
      data-selected={selected ? '' : undefined}
      aria-label={`${title}, ${HEALTH[status.health]}, ${status.done} of ${status.total} landed${dueDate === null ? '' : `, due ${shortDate(dueDate)}`}`}
      aria-current={selected || undefined}
      title={title}
      className={s.card}
      onClick={() => onSelect(id)}
      onDoubleClick={() => onOpen(id)}
    >
      <span className={s.head}>
        <span className={s.cardTitle}>{title}</span>
        {dueDate !== null && <span className={s.due}>due {shortDate(dueDate)}</span>}
        <span className={s.health} data-health={status.health}>
          {HEALTH[status.health]}
        </span>
      </span>
      <MixBar mix={mix} />
      <span className={s.counts}>
        <span>
          <span className={s.strong}>{status.done}</span>
          <span className={s.quiet}>
            /{status.total} landed · {pct}%
          </span>
        </span>
        <span className={s.spacer} />
        {CELLS.map((cell) => {
          const n = status[cell.key];
          return (
            <span
              key={cell.key}
              title={`${n} ${cell.label}`}
              data-state={n > 0 ? cell.tone : undefined}
              className={s.cell}
            >
              {cell.glyph} {n}
            </span>
          );
        })}
      </span>
      <span className={s.next}>
        {next !== null ? (
          <>
            <span>Next</span>
            {next.key && <span className={s.nextId}>{next.key}</span>}
            <span className={s.nextTitle}>{next.title}</span>
          </>
        ) : (
          <span className={s.nextTitle}>
            {finished ? 'All landed' : openCount === 0 ? 'No open tasks' : `${openCount} open, none ready to start`}
          </span>
        )}
      </span>
    </button>
  );
});
