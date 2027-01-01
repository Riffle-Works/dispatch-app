// The issue list and board (app lane U1): one `task.query` for the display,
// drawn as a grouped list or as columns. Edits go through `task.set`; drops
// show at once and the core's next answer confirms them. Other views (My
// issues, saved views) render this with their own project and display.
import { ColumnsIcon, ListIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { Empty } from '@/components/Empty';
import { useNeeds, useTheirWaits } from '@/components/need-mark';
import { ProjectPick } from '@/components/ProjectPick';
import { STATUS_ORDER } from '@/components/task-glyphs';
import { useCore, useProjects, useRuns } from '@/core/store';
import { ShareNudge } from '@/panels/team/Projects';
import { sameFindings, taskFindings } from '@/lib/security';
import { setProjectInView, show } from '@/shell/nav';
import { NewTaskIcon } from '@/shell/NewTaskButton';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';
import { useLabelOptions, useMilestoneOptions, usePeopleOptions } from '@/ui/properties';
import { dispatchOrOpen } from '@/views/issue/DispatchButton';
import { failureText } from '@/views/issue/run-action';

import { type Issue, setTask, useDisplay, useFolded, useIssueQuery, applyChange } from './data';
import { DisplayPopover } from './DisplayPopover';
import { IssueBoard } from './IssueBoard';
import { IssueContext, type IssueCtx, type Place } from './IssueRow';
import { IssueList } from './IssueList';
import {
  type Change,
  childProgress,
  columnsField,
  type Drop,
  dropChanges,
  liveRuns,
  progressSections,
  sameList,
  sameLive,
  sameProgress,
  sections as toSections,
  uid,
  withRuns,
} from './model';
import { EMPTY, prune, selectRange, setMany, toggle, visibleOrder } from './selection';
import { createSelectionStore, SelectionBar, useAnySelected } from './SelectionBar';
import { openTaskModal, useTaskModal } from '@/shell/task-modal';

const ALL = 'all';

/** Opens an issue in the task modal. */
function openIssue(t: Issue) {
  openTaskModal(t.project, t.id);
}

/** The modal hands focus back to the row it opened from. Answered there, the
 *  task may have moved to another group and its old row be gone: its new row
 *  takes the focus, so the keyboard stays where it was. */
function useRowFocus() {
  const at = useTaskModal();
  const was = useRef(at);
  useEffect(() => {
    const left = was.current;
    was.current = at;
    if (at !== null || left === null) return;
    // After the modal has closed and tried its own way back.
    const t = setTimeout(() => {
      if (document.activeElement !== document.body) return;
      document.querySelector<HTMLElement>(`[data-uid="${CSS.escape(uid(left))}"]`)?.focus();
    }, 200);
    return () => clearTimeout(t);
  }, [at]);
}

const rank = (s: string) => {
  const i = STATUS_ORDER.indexOf(s);
  return i < 0 ? STATUS_ORDER.length : i;
};

/** `value`, or the one before it when `same` says they match: derived data
 *  that keeps its identity across answers that do not change it. */
function useStable<T>(value: T, same: (a: T, b: T) => boolean): T {
  const kept = useRef(value);
  if (kept.current !== value && !same(kept.current, value)) kept.current = value;
  return kept.current;
}

/** The properties set on any of these tasks: the list draws no column for one that is not. */
function filled(tasks: readonly Issue[]): string[] {
  const set = (v: unknown) => (Array.isArray(v) ? v.length > 0 : v != null && v !== '');
  return ['labels', 'milestone', 'estimate', 'dueDate'].filter((p) => tasks.some((t) => set(t.fields[p])));
}

export function IssuesView({
  project: projectProp,
  display: initial,
  header,
  empty,
}: {
  /** A project id; left out, the viewer picks (saved), or every project. */
  project?: string;
  /** The display to start from (a saved view's); else the viewer's last. */
  display?: unknown;
  /** Renders the header: given the project picker, layout switch and Display button. */
  header: (controls: ReactNode) => ReactNode;
  /** Shown in place of "No tasks." when there are no tasks in any project. */
  empty?: ReactNode;
}) {
  const none = useCore((s) => s.lists.tasks?.length === 0);
  const projects = useProjects();
  const [display, setDisplay] = useDisplay(initial);
  const [picked, setPicked] = useState(() => {
    try {
      return localStorage.getItem('issues.project') ?? ALL;
    } catch {
      return ALL;
    }
  });
  const project = projectProp ?? (picked === ALL ? null : picked);
  const pick = (id: string | null) => {
    setPicked(id ?? ALL);
    try {
      localStorage.setItem('issues.project', id ?? ALL);
    } catch {}
    // Opened on a project: back to the page that keeps its own pick.
    if (projectProp !== undefined) show('issues', {});
  };
  useEffect(() => setProjectInView(project), [project]);
  const q = useIssueQuery(display, project);
  const { patch, optimistic, refresh } = q;
  const [folded, toggleFold] = useFolded(project ?? ALL);
  const [error, setError] = useState<string | null>(null);

  const group = display.layout === 'board' ? columnsField(display) : display.group;
  const subGroup = group === 'none' ? 'none' : display.subGroup;
  const answer = q.answer;
  // Which tasks a live run holds, kept the same object until a run starts or ends.
  const runs = useRuns();
  const liveRun = useStable(useMemo(() => liveRuns(runs), [runs]), sameLive);
  const findings = useStable(useMemo(() => taskFindings(runs), [runs]), sameFindings);
  useRowFocus();
  // What waits on you (Coming in's items, by task), and on teammates.
  const needs = useNeeds();
  const theirs = useTheirWaits();
  const list = useMemo(() => {
    if (!answer) return [];
    const d = { subIssues: display.subIssues, group, subGroup, emptyGroups: display.emptyGroups };
    const made = group === 'progress' ? progressSections(answer, liveRun, d, folded, needs) : toSections(answer, d, folded);
    return withRuns(made, liveRun, findings, needs, theirs);
  }, [answer, display.subIssues, display.emptyGroups, group, subGroup, folded, liveRun, findings, needs, theirs]);

  // The project's statuses: the core's status groups (in the project's order) and any status in use.
  const statusList = useMemo(() => {
    const seen = new Set<string>();
    if (group === 'status') for (const s of list) if (s.key) seen.add(s.key);
    for (const t of answer?.tasks ?? []) if (typeof t.fields.status === 'string') seen.add(t.fields.status);
    const fromCore = group === 'status' ? list.map((s) => s.key).filter((k): k is string => !!k) : [];
    return [...fromCore, ...[...seen].filter((s) => !fromCore.includes(s)).sort((a, b) => rank(a) - rank(b))];
  }, [answer, list, group]);
  const statuses = useStable(statusList, sameList);
  const progress = useStable(useMemo(() => childProgress(answer?.tasks ?? []), [answer]), sameProgress);
  const columns = useStable(useMemo(() => filled(answer?.tasks ?? []), [answer]), sameList);
  const people = usePeopleOptions();
  const labels = useLabelOptions();
  const milestones = useMilestoneOptions(project ?? undefined);

  const write = useCallback(
    (t: Issue, change: Change) =>
      setTask(t, change).catch((e: unknown) => {
        setError(String((e as Error)?.message ?? e));
        refresh();
      }),
    [refresh]
  );

  const dragging = useRef<{ index: number; place: Place } | null>(null);
  const [selection] = useState(createSelectionStore);
  const order = useMemo(() => visibleOrder(list, folded, display.layout === 'board'), [list, folded, display.layout]);
  // `edit`, `drop` and `select` read the latest answer through a ref, so a new
  // answer leaves the context (and every row reading it) alone.
  const live = useRef({ answer, display, group, subGroup, order });
  live.current = { answer, display, group, subGroup, order };

  // Rows that left the answer (filtered out, deleted) leave the selection.
  useEffect(() => {
    if (answer) selection.set(prune(selection.get(), new Set(answer.tasks.map(uid))));
  }, [answer, selection]);
  // Esc clears the selection, unless a field, menu or dialog has it.
  const anySelected = useAnySelected(selection);
  useEffect(() => {
    if (!anySelected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest('input,textarea,[contenteditable=true],[role=dialog],[role=menu],[data-slot=popover-content]')) return;
      selection.set(EMPTY);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [anySelected, selection]);
  const selectedIssues = useCallback(() => {
    const ids = selection.get().ids;
    return (live.current.answer?.tasks ?? []).filter((t) => ids.has(uid(t)));
  }, [selection]);
  const ctx = useMemo<IssueCtx>(
    () => ({
      display,
      statuses,
      people,
      labels,
      milestones,
      progress,
      columns,
      edit: (index, change) => {
        const t = live.current.answer?.tasks[index];
        if (!t) return;
        setError(null);
        patch(index, change);
        void write(t, change);
      },
      open: openIssue,
      dispatch: (t, context) => {
        setError(null);
        dispatchOrOpen(t, context).catch((e: unknown) => setError(failureText(e)));
      },
      selectAll: (ids, on) => selection.set(setMany(selection.get(), ids, on)),
      selection,
      select: (t, how) => {
        const id = uid(t);
        const sel = selection.get();
        selection.set(how === 'range' ? selectRange(sel, live.current.order, id) : toggle(sel, id));
      },
      toggleFold,
      dragStart: (index, place) => (dragging.current = { index, place }),
      drop: (place, at) => {
        const from = dragging.current;
        dragging.current = null;
        const { answer, display, group, subGroup } = live.current;
        if (!from || !answer) return;
        const drop: Drop = {
          index: from.index,
          from: { group: from.place.group, lane: from.place.lane },
          to: { group: place.group, lane: place.lane, at },
        };
        const sameGroup = drop.from.group === drop.to.group;
        const sameSpot = sameGroup && (drop.from.lane ?? null) === (drop.to.lane ?? null);
        // A drag can't move an issue to another project.
        if ((group === 'project' && !sameGroup) || (subGroup === 'project' && !sameSpot && sameGroup)) return;
        let manual = display.order === 'manual';
        if (!manual && sameSpot) {
          // Reordering by hand switches the list to manual order, as Linear does.
          setDisplay({ order: 'manual', dir: 'asc' });
          manual = true;
        }
        const changes = dropChanges(answer, place.section, drop, { group, lane: subGroup }, manual);
        if (!changes.length) return;
        setError(null);
        const moved = uid(answer.tasks[from.index]);
        const mine = changes.find((c) => uid(c.task) === moved);
        optimistic(drop, (t) => (mine ? applyChange(t, mine.change) : t));
        for (const c of changes) {
          if (uid(c.task) !== moved) patch(answer.tasks.indexOf(c.task), c.change);
          void write(c.task, c.change);
        }
      },
    }),
    [
      display,
      statuses,
      people,
      labels,
      milestones,
      progress,
      columns,
      patch,
      optimistic,
      write,
      toggleFold,
      setDisplay,
      selection,
    ]
  );

  const controls = (
    <div className="flex h-full min-w-0 flex-1 items-center gap-1.5">
      {error && (
        <span role="alert" className="text-red max-w-64 truncate text-[12px]" title={error}>
          {error}
        </span>
      )}
      <ProjectPick all projects={projects} value={project} onChange={pick} />
      <ShareNudge project={project} />
      <div data-tauri-drag-region className="h-full flex-1" />
      <ToggleGroup
        value={[display.layout]}
        onValueChange={(v: string[]) => v[0] && setDisplay({ layout: v[0] as 'list' | 'board' })}
        aria-label="Layout"
        size="sm"
      >
        <ToggleGroupItem value="list" aria-label="List" className="size-6 min-w-6 px-0">
          <ListIcon />
        </ToggleGroupItem>
        <ToggleGroupItem value="board" aria-label="Board" className="size-6 min-w-6 px-0">
          <ColumnsIcon />
        </ToggleGroupItem>
      </ToggleGroup>
      <DisplayPopover display={display} onChange={setDisplay} />
      <NewTaskIcon project={project} />
    </div>
  );

  let body: ReactNode;
  if (q.error && !answer) body = <Empty>Couldn't load tasks: {q.error}</Empty>;
  else if (!answer) body = <Empty>Loading…</Empty>;
  else if (!answer.total && none && empty) body = empty;
  else if (!answer.total && !display.emptyGroups) body = <Empty>No tasks.</Empty>;
  else if (display.layout === 'board')
    body = <IssueBoard sections={list} group={group} subGroup={subGroup} folded={folded} toggleFold={toggleFold} />;
  else body = <IssueList sections={list} group={group} subGroup={subGroup} folded={folded} toggleFold={toggleFold} />;

  return (
    <IssueContext.Provider value={ctx}>
      {header(controls)}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {body}
        <SelectionBar store={selection} selected={selectedIssues} />
      </div>
    </IssueContext.Provider>
  );
}
