// One issue, as a list row and as a board card. Every property cell is a U0
// picker; right-click is U0's property menu. Rows drag (HTML5 drag and drop:
// the window has `dragDropEnabled: false`) and take drops above or below.
import { ArrowUpRightIcon, ChevronRightIcon, CopyIcon, ExternalLinkIcon, PlayIcon, ShieldAlertIcon } from 'lucide-react';
import { createContext, Fragment, memo, useContext, useEffect, useState, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';

import { useCore, useProjects, useRuns } from '@/core/store';
import { heldLabel } from '@/lib/machine';
import { machineOf } from '@/lib/place';
import { issuesLabel } from '@/lib/security';
import { opening } from '@/lib/fenced';
import { cn } from '@/lib/utils';
import { show } from '@/shell/nav';
import { RowCell } from '@/ui/ai/columns';
import { IconButton } from '@/ui/ai/icon-button';
import { Button } from '@/ui/button';
import { Checkbox } from '@/ui/checkbox';
import { ContextMenuItem, ContextMenuShortcut } from '@/ui/context-menu';
import {
  AssigneePicker,
  DatePicker,
  EstimatePicker,
  LabelPicker,
  MilestonePicker,
  PriorityPicker,
  PropertyContextMenu,
  StatusPicker,
  assigneeSection,
  estimateSection,
  labelsSection,
  prioritySection,
  recordSection,
  statusSection,
  type PropertyOption,
} from '@/ui/properties';
import { DispatchSplit } from '@/views/issue/DispatchSplit';
import { runAction, runActionLabel } from '@/views/issue/run-action';
import { NeedMark, TheirMark } from '@/components/need-mark';
import type { Need } from '@/components/needs';


import type { Issue } from './data';
import { LiveDot } from './groups';
import { type Change, type Display, type LiveRun, type Row, sameRowProps, type Section, uid } from './model';
import { clickIntent } from './selection';
import { AT_REST } from './row-select';
import { type SelectionStore, useAnySelected, useIsSelected } from './SelectionBar';

/** Where a row sits: its section (for drop order) and its group and lane keys. */
export interface Place {
  section: Section<Issue>;
  group: string | null;
  /** The sub-group's key, when the display has sub-groups. */
  lane?: string | null;
}

export interface IssueCtx {
  display: Display;
  statuses: string[];
  people: PropertyOption[];
  labels: PropertyOption[];
  milestones: PropertyOption[];
  /** Sub-issue progress counted from the answer, for parents the core sends none for. */
  progress: Map<string, { total: number; done: number }>;
  /** The properties some task here has set, each a column of the list. */
  columns: string[];
  edit: (index: number, change: Change) => void;
  open: (t: Issue) => void;
  /** Opens its live run, else starts one (`d` on a focused row), with extra context. */
  dispatch: (t: Issue, context?: string) => void;
  /** The multi-select; rows read their own checkbox from it. */
  selection: SelectionStore;
  /** Toggles a row (⌘-click, `x`), or adds the range from the last one toggled (Shift-click). */
  select: (t: Issue, how: 'toggle' | 'range') => void;
  /** Selects or clears many rows at once, by `uid` (a group's checkbox). */
  selectAll: (ids: string[], on: boolean) => void;
  toggleFold: (id: string) => void;
  dragStart: (index: number, place: Place) => void;
  drop: (place: Place, at: number) => void;
}

export const IssueContext = createContext<IssueCtx | null>(null);
export const useIssues = () => useContext(IssueContext)!;

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const labelsOf = (t: Issue) => (Array.isArray(t.fields.labels) ? (t.fields.labels as string[]) : []);
const numOrNull = (v: unknown) => (typeof v === 'number' ? v : null);
const shortDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const when = (v: unknown) => {
  const ms = typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(ms) ? shortDate.format(ms) : '';
};

/** The issue's key: `DIS-123` once the core numbers it, else its id. */
export const issueKey = (t: Issue) => t.key || t.id;

// ---------------------------------------------------------------- drag and drop

const DROP_ATTR = 'data-drop';
function side(e: DragEvent<HTMLElement>, horizontal = false): 'before' | 'after' {
  const r = e.currentTarget.getBoundingClientRect();
  return horizontal ? (e.clientX < r.left + r.width / 2 ? 'before' : 'after') : e.clientY < r.top + r.height / 2 ? 'before' : 'after';
}
/** Drag handlers for a row or card: it drags itself and takes drops beside it. */
function useDnd(row: Row<Issue>, place: Place) {
  const ctx = useIssues();
  const at = (s: 'before' | 'after') => {
    const i = place.section.order.indexOf(row.index);
    return i < 0 ? place.section.order.length : i + (s === 'after' ? 1 : 0);
  };
  return {
    draggable: true,
    onDragStart: (e: DragEvent<HTMLElement>) => {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', issueKey(row.task));
      ctx.dragStart(row.index, place);
    },
    onDragOver: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.setAttribute(DROP_ATTR, side(e));
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => e.currentTarget.removeAttribute(DROP_ATTR),
    onDrop: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      e.stopPropagation();
      e.currentTarget.removeAttribute(DROP_ATTR);
      ctx.drop(place, at(side(e)));
    },
  };
}

/** Drop handlers for a whole group (its header, its empty space): lands last. */
export function useGroupDrop(place: Place) {
  const ctx = useIssues();
  return {
    onDragOver: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      e.currentTarget.setAttribute(DROP_ATTR, 'into');
    },
    onDragLeave: (e: DragEvent<HTMLElement>) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) e.currentTarget.removeAttribute(DROP_ATTR);
    },
    onDrop: (e: DragEvent<HTMLElement>) => {
      e.preventDefault();
      e.currentTarget.removeAttribute(DROP_ATTR);
      ctx.drop(place, place.section.order.length);
    },
  };
}

/** The drop line a row shows while something is dragged over it. */
export const DROP_LINE =
  'data-[drop=before]:shadow-[inset_0_2px_0_0_var(--primary)] data-[drop=after]:shadow-[inset_0_-2px_0_0_var(--primary)]';
export const DROP_INTO = 'data-[drop=into]:bg-surface-hover';

// ---------------------------------------------------------------- the menu

/** Dispatch, or Open run when one is live. Mounted only while the menu is
 *  open, so the rows themselves do not re-render on every run change. */
function DispatchItem({ t }: { t: Issue }) {
  const ctx = useIssues();
  const action = runAction(useRuns(), t);
  if (action.kind === 'none') return null;
  return (
    <ContextMenuItem onClick={() => ctx.dispatch(t)}>
      {action.kind === 'open' ? <ArrowUpRightIcon /> : <PlayIcon />}
      {runActionLabel(action)}
      <ContextMenuShortcut>D</ContextMenuShortcut>
    </ContextMenuItem>
  );
}

function IssueMenu({ row, children }: { row: Row<Issue>; children: React.ReactElement }) {
  const ctx = useIssues();
  const t = row.task;
  const set = (c: Change) => ctx.edit(row.index, c);
  return (
    <PropertyContextMenu
      sections={[
        statusSection(text(t.fields.status) || 'backlog', (status) => set({ status }), ctx.statuses),
        prioritySection(text(t.fields.priority), (priority) => set({ priority })),
        assigneeSection(text(t.fields.assignee) || null, (assignee) => set({ assignee }), ctx.people),
        labelsSection(labelsOf(t), (labels) => set({ fields: { labels } }), ctx.labels),
        estimateSection(numOrNull(t.fields.estimate), (estimate) => set({ fields: { estimate } })),
        recordSection(
          'Milestone',
          text(t.fields.milestone) || null,
          (milestone) => set({ fields: { milestone } }),
          ctx.milestones.filter((m) => m.value !== t.id)
        ),
      ]}
      actions={
        <>
          <DispatchItem t={t} />
          <ContextMenuItem onClick={() => ctx.open(t)}>
            <ExternalLinkIcon />
            Open
          </ContextMenuItem>
          <ContextMenuItem onClick={() => void navigator.clipboard?.writeText(issueKey(t))}>
            <CopyIcon />
            Copy key
          </ContextMenuItem>
        </>
      }
    >
      {children}
    </PropertyContextMenu>
  );
}

// ---------------------------------------------------------------- cells

/** The cells right of the title, when turned on. A card shows those set; the
 *  list keeps a column for each that any task has, so they line up. */
function Trailing({ row, board }: { row: Row<Issue>; board?: boolean }) {
  const ctx = useIssues();
  const projects = useProjects();
  const t = row.task;
  const on = (p: Display['properties'][number]) => ctx.display.properties.includes(p);
  const set = (c: Change) => ctx.edit(row.index, c);
  const labels = labelsOf(t);
  const estimate = numOrNull(t.fields.estimate);
  const due = text(t.fields.dueDate) || null;
  const milestone = text(t.fields.milestone) || null;
  const chip = 'h-5 px-1.5 text-[11px]';
  const bare = 'h-5 border-0 bg-transparent px-0 text-[12px] font-book text-muted-foreground tabular-nums';
  const cells: ReactNode[] = [];
  const add = (col: string, width: string, cell: ReactNode) => {
    if (board) cell && cells.push(<Fragment key={col}>{cell}</Fragment>);
    else if (cell || ctx.columns.includes(col))
      cells.push(
        <RowCell key={col} col={col} className={cn('flex items-center', width)}>
          {cell}
        </RowCell>
      );
  };
  if (on('labels'))
    add('labels', 'hidden w-28 @2xl:flex', labels.length > 0 && <LabelPicker variant="chip" dots className={bare} values={labels} labels={ctx.labels} onChange={(l) => set({ fields: { labels: l } })} />);
  if (on('milestone'))
    add(
      'milestone',
      'w-24 @3xl:w-36',
      milestone && <MilestonePicker variant="chip" className={cn(chip, 'max-w-full')} value={milestone} milestones={ctx.milestones} onChange={(m) => set({ fields: { milestone: m } })} />
    );
  if (on('estimate'))
    add('estimate', 'hidden w-5 justify-end @2xl:flex', estimate != null && <EstimatePicker variant="chip" bare className={cn(bare, !board && 'w-5 justify-end')} value={estimate} onChange={(e) => set({ fields: { estimate: e } })} />);
  if (on('dueDate'))
    add('dueDate', 'w-[94px] @2xl:w-[120px]', due && <DatePicker variant="chip" className={cn(chip, 'max-w-full')} value={due} onChange={(d) => set({ fields: { dueDate: d } })} />);
  if (on('project') && !board)
    cells.push(
      <RowCell key="p" col="project" className="text-muted-foreground w-20 text-[12px] @3xl:w-28">
        {projects.find((p) => p.id === t.project)?.name}
      </RowCell>
    );
  if (on('created'))
    cells.push(
      <span key="c" title="Created" className="text-muted-foreground w-12 text-right text-[12px] tabular-nums">
        {when(t.fields.created)}
      </span>
    );
  if (on('updated'))
    cells.push(
      <span key="u" title="Updated" className="text-muted-foreground w-12 text-right text-[12px] tabular-nums">
        {when(t.fields.updated)}
      </span>
    );
  return <>{cells}</>;
}

function Progress({ t }: { t: Issue }) {
  const ctx = useIssues();
  const s = t.subIssues ?? ctx.progress.get(uid(t));
  if (!s || !s.total) return null;
  const pct = Math.round((s.done / s.total) * 100);
  return (
    <span title={`${s.done} of ${s.total} sub-tasks done`} className="text-muted-foreground inline-flex shrink-0 items-center gap-1 text-[11px] tabular-nums">
      <svg viewBox="0 0 14 14" className="size-3" aria-hidden>
        <circle cx="7" cy="7" r="5.5" fill="none" stroke="currentColor" strokeOpacity=".3" strokeWidth="1.5" />
        <circle
          cx="7"
          cy="7"
          r="5.5"
          fill="none"
          stroke="var(--status-done)"
          strokeWidth="1.5"
          strokeDasharray={`${(pct / 100) * 34.56} 34.56`}
          transform="rotate(-90 7 7)"
        />
      </svg>
      {s.done}/{s.total}
    </span>
  );
}

// ---------------------------------------------------------------- the row

/** A focused row's or card's keys: Enter opens it, `d` dispatches it, `x` selects it (Linear-style). */
function rowKey(e: KeyboardEvent<HTMLElement>, t: Issue, ctx: IssueCtx) {
  if (e.currentTarget !== e.target) return;
  const plain = !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey;
  if (e.key === 'Enter') ctx.open(t);
  else if (e.key === 'd' && plain) {
    e.preventDefault();
    ctx.dispatch(t);
  } else if (e.key === 'x' && plain) {
    e.preventDefault();
    ctx.select(t, 'toggle');
  }
}

/** A row's or card's click: ⌘/Ctrl toggles it, Shift adds a range, else it opens. */
function rowClick(e: MouseEvent<HTMLElement>, t: Issue, ctx: IssueCtx) {
  if ((e.target as HTMLElement).closest('button,[role=menu],[role=checkbox],input,[data-select]')) return;
  const how = clickIntent(e);
  if (how === 'open') ctx.open(t);
  else ctx.select(t, how);
}

/** Shift-click would select the page's text between the clicks; this stops it. */
const noShiftSelect = (e: MouseEvent<HTMLElement>) => {
  if (e.shiftKey) e.preventDefault();
};

/** Minutes, hours or days since `ms`, in one short word: `4m`, `2h`, `3d`. */
export function since(ms: number, now: number): string {
  const m = Math.max(0, Math.round((now - ms) / 60000));
  return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`;
}

/** The time now, again every minute: for "working 12m" to keep up. */
function useMinute(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** A running row's mark: a live dot and how long its agent has worked, or,
 *  while the core holds its start for a busy Mac, that it waits. */
function Working({ run }: { run: LiveRun }) {
  const on = useCore((s) => machineOf(s.core));
  if (run.held) {
    return (
      <span title={`It starts once ${on ?? 'the Mac'} has room`} className="text-muted-foreground shrink-0 text-[12px]">
        {heldLabel(on)}
      </span>
    );
  }
  return <Worked from={run.since} />;
}

function Worked({ from }: { from: number }) {
  const now = useMinute();
  return (
    <span title="An agent is working on it" className="text-state-working flex shrink-0 items-center gap-1.5 text-[12px] tabular-nums">
      <LiveDot className="size-1.5" />
      {since(from, now)}
    </span>
  );
}

/** What the task waits on you for, and how long it has: in place of how long
 *  its agent has worked, since it does nothing until you answer. */
function Waits({ need, className }: { need: Need; className?: string }) {
  const now = useMinute();
  return <NeedMark need={need} waited={since(need.atMs, now)} className={className} />;
}

/** A small shield while its newest run has open security findings; opens that run. */
function Shield({ findings: f }: { findings: Row<Issue>['findings'] }) {
  if (!f) return null;
  return (
    <IconButton
      label={issuesLabel(f.count)}
      title={issuesLabel(f.count)}
      onClick={(e) => {
        e.stopPropagation();
        show('run', { run: f.run });
      }}
      className={cn('size-5', f.high > 0 ? 'text-state-failed' : 'text-state-waiting')}
    >
      <ShieldAlertIcon />
    </IconButton>
  );
}

/**
 * A row's action, shown on hover at its right: Open run while one works on
 * it or waits on you, else Dispatch (its chevron adds context) unless it is done. Clicks stay
 * here: the context popover is portaled, and its clicks would open the task.
 */
function RowAction({ t, run }: { t: Issue; run: string | null }) {
  const ctx = useIssues();
  const action = run ? 'open' : runAction([], t).kind;
  if (action === 'none') return null;
  return (
    <span
      className="hidden shrink-0 items-center group-hover/row:flex group-focus-visible/row:flex has-[[data-popup-open]]:flex"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {action === 'open' ? (
        <Button size="xs" variant="secondary" onClick={() => run && show('run', { run })}>
          <ArrowUpRightIcon />
          Open run
        </Button>
      ) : (
        <DispatchSplit quiet onDispatch={(context) => ctx.dispatch(t, context)} />
      )}
    </span>
  );
}

/**
 * The row's checkbox: out of sight until the row is hovered or something is picked.
 * Its click is the row's toggle (Shift-click a range), so it never opens the issue.
 */
function SelectBox({ t, selected }: { t: Issue; selected: boolean }) {
  const ctx = useIssues();
  const any = useAnySelected(ctx.selection);
  return (
    <span
      data-select
      onMouseDown={noShiftSelect}
      onClick={(e) => {
        e.stopPropagation();
        ctx.select(t, e.shiftKey ? 'range' : 'toggle');
      }}
      className={cn('flex size-4 shrink-0 items-center justify-center', !any && AT_REST)}
    >
      <Checkbox checked={selected} tabIndex={-1} aria-label="Select" />
    </span>
  );
}

export const IssueRow = memo(function IssueRow({ row, place }: { row: Row<Issue>; place: Place }) {
  const ctx = useIssues();
  const t = row.task;
  const on = (p: Display['properties'][number]) => ctx.display.properties.includes(p);
  const set = (c: Change) => ctx.edit(row.index, c);
  const dnd = useDnd(row, place);
  const status = text(t.fields.status) || 'backlog';
  const nested = ctx.display.subIssues === 'nested';
  const selected = useIsSelected(ctx.selection, uid(t));
  return (
    <IssueMenu row={row}>
      <div
        role="row"
        data-slot="list-row"
        data-issue={issueKey(t)}
        data-uid={uid(t)}
        aria-selected={selected}
        tabIndex={0}
        {...dnd}
        onMouseDown={noShiftSelect}
        onClick={(e) => rowClick(e, t, ctx)}
        onKeyDown={(e) => rowKey(e, t, ctx)}
        className={cn(
          'group/row hover:bg-surface-hover focus-visible:bg-surface-hover flex h-8 cursor-default items-center gap-1.5 rounded-control pr-2 pl-1 outline-none',
          selected && 'bg-surface-selected hover:bg-surface-selected',
          DROP_LINE
        )}
        style={{ paddingLeft: 4 + row.depth * 20 }}
      >
        <SelectBox t={t} selected={selected} />
        {on('priority') && <PriorityPicker variant="icon" value={text(t.fields.priority)} onChange={(priority) => set({ priority })} />}
        {on('id') && (
          <span className="text-muted-foreground w-(--row-id) shrink-0 truncate text-[12px] tabular-nums" title={t.id}>
            {t.key ?? ''}
          </span>
        )}
        {on('status') && <StatusPicker variant="icon" value={status} statuses={ctx.statuses} onChange={(s) => set({ status: s })} />}
        <span className="min-w-0 truncate text-[13px] font-medium">{text(t.fields.title) || t.key || 'Untitled'}</span>
        <Said body={t.fields.body} className="min-w-0 shrink-[9999] truncate text-[12px]" />
        {on('subIssues') && <Progress t={t} />}
        {nested && row.children > 0 && (
          // After the title, so every row starts at the same place.
          <button
            type="button"
            aria-label={row.collapsed ? 'Show sub-tasks' : 'Hide sub-tasks'}
            aria-expanded={!row.collapsed}
            onClick={() => ctx.toggleFold(uid(t))}
            className="text-muted-foreground hover:text-foreground flex size-4 shrink-0 items-center justify-center rounded-[4px]"
          >
            <ChevronRightIcon className={cn('size-3 transition-transform duration-100', !row.collapsed && 'rotate-90')} />
          </button>
        )}
        <span className="min-w-4 flex-1" />
        <span className="flex shrink-0 items-center gap-2 @2xl:gap-3">
          {/* Before the columns, so what only some rows have moves none of them. */}
          <RowAction t={t} run={row.run?.id ?? row.need?.run ?? null} />
          <Shield findings={row.findings} />
          {/* Narrow, the title keeps its room and the mark its kind. */}
          {(row.need || row.run || row.theirs || row.findings) && (
            <RowCell col="mark" className="w-[110px] @2xl:w-[136px] @3xl:w-56">
              {row.need ? (
                <Waits need={row.need} className="@max-2xl:**:data-[slot=need-more]:hidden" />
              ) : row.run ? (
                <Working run={row.run} />
              ) : (
                row.theirs && <TheirMark who={row.theirs} />
              )}
            </RowCell>
          )}
          <Trailing row={row} />
          {on('assignee') && (
            <AssigneePicker variant="icon" value={text(t.fields.assignee) || null} people={ctx.people} onChange={(assignee) => set({ assignee })} />
          )}
        </span>
      </div>
    </IssueMenu>
  );
}, sameRowProps);

/** For a report from outside, whose title names only where it came from:
 *  how it opens. */
function Said({ body, className }: { body: unknown; className: string }) {
  const line = opening(body);
  return line ? <span className={cn('text-muted-foreground font-book', className)}>{line}</span> : null;
}

// ---------------------------------------------------------------- the card

export const IssueCard = memo(function IssueCard({ row, place }: { row: Row<Issue>; place: Place }) {
  const ctx = useIssues();
  const t = row.task;
  const on = (p: Display['properties'][number]) => ctx.display.properties.includes(p);
  const set = (c: Change) => ctx.edit(row.index, c);
  const dnd = useDnd(row, place);
  const status = text(t.fields.status) || 'backlog';
  const selected = useIsSelected(ctx.selection, uid(t));
  return (
    <IssueMenu row={row}>
      <div
        role="listitem"
        data-slot="list-row"
        data-issue={issueKey(t)}
        data-uid={uid(t)}
        data-selected={selected || undefined}
        tabIndex={0}
        {...dnd}
        onMouseDown={noShiftSelect}
        onClick={(e) => rowClick(e, t, ctx)}
        onKeyDown={(e) => rowKey(e, t, ctx)}
        className={cn(
          'group/row bg-card hover:bg-surface-hover border-border flex cursor-default flex-col gap-1 rounded-card border-[0.5px] px-2.5 pt-2 pb-1.5 shadow-xs outline-none [content-visibility:auto] [contain-intrinsic-size:auto_76px] focus-visible:ring-2 focus-visible:ring-ring',
          selected && 'bg-surface-selected hover:bg-surface-selected border-primary',
          DROP_LINE
        )}
      >
        <div className="flex h-5 items-center gap-1.5">
          <SelectBox t={t} selected={selected} />
          {on('id') && t.key && <span className="text-muted-foreground text-[12px] tabular-nums">{t.key}</span>}
          <span className="flex-1" />
          <Shield findings={row.findings} />
          {!row.need && row.run && <Working run={row.run} />}
          {on('assignee') && (
            <AssigneePicker variant="icon" className="size-5" value={text(t.fields.assignee) || null} people={ctx.people} onChange={(assignee) => set({ assignee })} />
          )}
        </div>
        <div className="flex items-start gap-1.5">
          {on('status') && <StatusPicker variant="icon" className="-mt-0.5 size-5" value={status} statuses={ctx.statuses} onChange={(s) => set({ status: s })} />}
          <span className="line-clamp-2 min-w-0 text-[13px] leading-[18px] font-medium">
            {text(t.fields.title) || t.key || 'Untitled'}
            <Said body={t.fields.body} className="line-clamp-2 text-[12px]" />
          </span>
        </div>
        {row.need ? <Waits need={row.need} className="h-5" /> : row.theirs && <TheirMark who={row.theirs} />}
        <div className="flex min-h-6 flex-wrap items-center gap-x-2.5 gap-y-1">
          {on('priority') && (
            <PriorityPicker variant="icon" className="size-5" value={text(t.fields.priority)} onChange={(priority) => set({ priority })} />
          )}
          {on('subIssues') && <Progress t={t} />}
          <Trailing row={row} board />
        </div>
      </div>
    </IssueMenu>
  );
}, sameRowProps);
