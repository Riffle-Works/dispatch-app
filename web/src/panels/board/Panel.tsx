// The Board: a project's tasks by status, as a grouped list or as columns,
// filtered by words, priority and label. Same data and filters as
// defaults/mods/board; `show('board', {project, mode, words, priority, label,
// task})` opens it with any of them set (the sidebar's projects, Going out's
// runs). Both layouts are virtualized: 1,000 tasks cost what 30 do.
import { useVirtualizer } from '@tanstack/react-virtual';
import { ColumnsIcon, ListIcon, SearchIcon, SparklesIcon } from 'lucide-react';
import {
  Activity,
  type KeyboardEvent,
  memo,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { Empty } from '@/components/Empty';
import {
  PriorityGlyph,
  PRIORITIES,
  STATUS_ORDER,
  StatusGlyph,
  statusLabel,
  statusTint,
} from '@/components/task-glyphs';
import { type Task, useProjects, useTasks } from '@/core/store';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { NoProjects } from '@/shell/add-project';
import { setProjectInView, show, usePanelArgs } from '@/shell/nav';
import { NewTaskButton, NewTaskIcon } from '@/shell/NewTaskButton';
import { useFrame } from '@/shell/frame';
import { GroupHeader } from '@/ui/ai/group-header';
import { IconButton } from '@/ui/ai/icon-button';
import { ListRow } from '@/ui/ai/list-row';
import { LabelPill } from '@/ui/ai/pill';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/ui/input-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

import { labelColor } from '@/components/colors';
import { ShareNudge } from '@/panels/team/Projects';
import { openTaskModal } from '@/shell/task-modal';
import { GroupBox, noShiftSelect, RowBox, type RowSelect, uid, useRowSelect } from '@/views/issues/row-select';
import { SelectionBar, useIsSelected } from '@/views/issues/SelectionBar';

type Mode = 'list' | 'columns';
type Args = {
  project?: string;
  mode?: Mode;
  words?: string;
  priority?: string;
  label?: string;
  task?: string;
};

function saved(key: string, fallback: string) {
  try {
    return localStorage.getItem(`board.${key}`) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(`board.${key}`, value);
  } catch {}
}
/** One filter: kept per viewer, set by `show('board', args)`. */
function useSaved(key: keyof Args, fallback: string, args: Args) {
  const [v, setV] = useState(() => (args[key] as string | undefined) ?? saved(key, fallback));
  useEffect(() => {
    const a = args[key] as string | undefined;
    if (a !== undefined) setV(a);
  }, [args, key]);
  return [v, (next: string) => (setV(next), save(key, next))] as const;
}

const field = (t: Task, k: string) => t.fields[k] as unknown;
const title = (t: Task) => String(field(t, 'title') ?? t.key ?? 'Untitled');
const status = (t: Task) => String(field(t, 'status') ?? 'backlog');
const priority = (t: Task) => String(field(t, 'priority') ?? 'none');
const labels = (t: Task) => (Array.isArray(field(t, 'labels')) ? (field(t, 'labels') as string[]) : []);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

type Groups = ReadonlyArray<readonly [string, Task[]]>;

function groupByStatus(tasks: Task[]): Groups {
  const groups = new Map<string, Task[]>();
  for (const s of STATUS_ORDER) groups.set(s, []);
  for (const t of tasks) {
    const s = status(t);
    if (!groups.has(s)) groups.set(s, []);
    groups.get(s)!.push(t);
  }
  const rank = (t: Task) => PRIORITIES.indexOf(priority(t));
  return [...groups.entries()]
    .filter(([, list]) => list.length > 0)
    .map(([s, list]) => [s, list.sort((a, b) => rank(a) - rank(b))] as const);
}

export default function Board() {
  const args = usePanelArgs<Args>('board');
  const frame = useFrame();
  const projects = useProjects();
  const all = useTasks();
  const [projectId, setProjectId] = useSaved('project', '', args);
  const [mode, setMode] = useSaved('mode', 'list', args);
  const [words, setWords] = useSaved('words', '', args);
  const [prio, setPrio] = useSaved('priority', 'any', args);
  const [label, setLabel] = useSaved('label', 'any', args);
  // A task opens in the task modal; `show('board', { task })` still opens one.
  const openId = useCallback(
    (id: string) => {
      const t = all.find((x) => x.id === id);
      if (t) openTaskModal(t.project, t.id);
    },
    [all]
  );
  const asked = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!args.task || asked.current === args.task) return;
    const t = all.find((x) => x.id === args.task);
    if (!t) return;
    asked.current = args.task;
    openTaskModal(t.project, t.id);
  }, [args.task, all]);
  // Typing stays at one frame; the 1,000-row filter follows a beat behind.
  const query = useDeferredValue(words.trim().toLowerCase());

  const project = projects.find((p) => p.id === projectId || p.name === projectId) ?? projects[0];
  useEffect(() => setProjectInView(project?.id), [project?.id]);
  const mine = useMemo(
    () => all.filter((t) => t.project === project?.id && (field(t, 'kind') ?? 'task') === 'task'),
    [all, project?.id]
  );
  const allLabels = useMemo(() => [...new Set(mine.flatMap(labels))].sort(), [mine]);
  const tasks = useMemo(
    () =>
      mine.filter(
        (t) =>
          (prio === 'any' || priority(t) === prio) &&
          (label === 'any' || labels(t).includes(label)) &&
          (query === '' || title(t).toLowerCase().includes(query) || t.id.includes(query))
      ),
    [mine, prio, label, query]
  );
  const groups = useMemo(() => groupByStatus(tasks), [tasks]);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = useCallback(
    (st: string) =>
      setCollapsed((c) => {
        const n = new Set(c);
        if (!n.delete(st)) n.add(st);
        return n;
      }),
    []
  );
  const order = useMemo(
    () => groups.flatMap(([s, list]) => (mode === 'list' && collapsed.has(s) ? [] : list.map(uid))),
    [groups, collapsed, mode]
  );
  const select = useRowSelect(tasks, order);
  const seenRef = useRef({ list: false, columns: false });
  seenRef.current[mode === 'columns' ? 'columns' : 'list'] = true;
  const seen = seenRef.current;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title={projects.length === 0 ? 'Board' : undefined}>
        {projects.length > 0 && (
          <>
            <Select value={project?.id ?? ''} onValueChange={(v) => setProjectId(v)}>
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
            <span className="text-muted-foreground font-book text-[12px] tabular-nums">
              {tasks.length === mine.length ? mine.length : `${tasks.length} of ${mine.length}`}
            </span>
            <ShareNudge project={project?.id} />
            <div data-tauri-drag-region className="h-full flex-1" />
            <InputGroup className="h-7 w-48">
              <InputGroupAddon>
                <SearchIcon aria-hidden />
              </InputGroupAddon>
              <InputGroupInput
                data-bench="filter"
                value={words}
                onChange={(e) => setWords(e.target.value)}
                placeholder="Filter"
                aria-label="Filter by words"
              />
            </InputGroup>
            <Select value={prio} onValueChange={(v) => setPrio(v)}>
              <SelectTrigger size="sm" aria-label="Priority">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any priority</SelectItem>
                {PRIORITIES.map((p) => (
                  <SelectItem key={p} value={p}>
                    <PriorityGlyph priority={p} /> {cap(p)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {allLabels.length > 0 && (
              <Select value={label} onValueChange={(v) => setLabel(v)}>
                <SelectTrigger size="sm" aria-label="Label">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">Any label</SelectItem>
                  {allLabels.map((l) => (
                    <SelectItem key={l} value={l}>
                      <span className="size-2 rounded-full" style={{ background: labelColor(l) }} /> {l}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <ToggleGroup
              value={[mode]}
              onValueChange={(v) => v[0] && setMode(v[0] as Mode)}
              aria-label="Layout"
              size="sm"
            >
              <ToggleGroupItem value="list" aria-label="List" data-bench="mode-list">
                <ListIcon />
              </ToggleGroupItem>
              <ToggleGroupItem value="columns" aria-label="Columns" data-bench="mode-columns">
                <ColumnsIcon />
              </ToggleGroupItem>
            </ToggleGroup>
            {project && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <IconButton
                      label={`${project.name || 'Unnamed project'}'s Overseer`}
                      onClick={() => show('overseer', { project: project.id })}
                    />
                  }
                >
                  <SparklesIcon />
                </TooltipTrigger>
                <TooltipContent>{project.name || 'Unnamed project'}'s Overseer</TooltipContent>
              </Tooltip>
            )}
            <NewTaskIcon project={project?.id} />
          </>
        )}
      </PanelHeader>
      {projects.length === 0 ? (
        <NoProjects />
      ) : tasks.length === 0 ? (
        <div className="m-auto flex flex-col items-center gap-2">
          <Empty>{mine.length === 0 ? 'No tasks in this project.' : 'No task matches.'}</Empty>
          {mine.length === 0 && <NewTaskButton size="sm" project={project?.id} />}
        </div>
      ) : (
        // Both layouts stay mounted once shown: switching is a show/hide.
        <div className="relative flex min-h-0 flex-1 flex-col">
          {seen.list && (
            <Activity mode={mode === 'list' ? 'visible' : 'hidden'}>
              <ListLayout groups={groups} onOpen={openId} select={select} collapsed={collapsed} onToggle={toggle} />
            </Activity>
          )}
          {seen.columns && (
            <Activity mode={mode === 'columns' ? 'visible' : 'hidden'}>
              <ColumnsLayout groups={groups} onOpen={openId} select={select} />
            </Activity>
          )}
          <SelectionBar store={select.store} selected={select.selected} />
        </div>
      )}
    </div>
  );
}

type Row = { kind: 'group'; status: string; count: number } | { kind: 'task'; task: Task };

function Labels({ t }: { t: Task }) {
  const ls = labels(t);
  if (ls.length === 0) return null;
  return (
    <span className="flex items-center gap-1">
      {ls.map((l) => (
        <LabelPill key={l} color={labelColor(l)} className="h-5 text-[11px]">
          {l}
        </LabelPill>
      ))}
    </span>
  );
}

// Rows are memoized on their task: a scroll re-renders the virtualizer's
// wrappers only, not the ~50 rows on screen (the list's frame budget).
type Opens = { onOpen: (id: string) => void; select: RowSelect };

/** What a row or card does: a click opens it, ⌘/Shift-click and `x` pick it. */
function useRow(t: Task, { onOpen, select }: Opens) {
  const id = uid(t);
  return {
    selected: useIsSelected(select.store, id),
    onMouseDown: noShiftSelect,
    onClick: (e?: MouseEvent<HTMLDivElement>) => {
      if (!select.click(id, e)) onOpen(t.id);
    },
    onKeyDown: (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'x' && !e.metaKey && !e.ctrlKey) select.tick(id, false);
    },
  };
}

const TaskRow = memo(function TaskRow({ task, ...opens }: { task: Task } & Opens) {
  const row = useRow(task, opens);
  return (
    <ListRow
      role="listitem"
      className="h-8 px-2"
      {...row}
      select={<RowBox select={opens.select} id={uid(task)} />}
      leading={<PriorityGlyph priority={priority(task)} />}
      id={task.key ? <span className="text-[12px]" title={task.id}>{task.key}</span> : undefined}
      status={<StatusGlyph status={status(task)} />}
      title={title(task)}
      trailing={<Labels t={task} />}
    />
  );
});

const StatusHeader = memo(function StatusHeader({
  status: st,
  count,
  collapsed,
  onToggle,
  box,
}: {
  status: string;
  count: number;
  box: ReactNode;
  collapsed: boolean;
  onToggle: (status: string) => void;
}) {
  return (
    <GroupHeader
      className="h-8 rounded-[6px]"
      tint={statusTint(st)}
      icon={<StatusGlyph status={st} />}
      name={
        <span className="flex items-center gap-2">
          {box}
          {statusLabel(st)}
        </span>
      }
      count={count}
      collapsed={collapsed}
      onToggle={() => onToggle(st)}
    />
  );
});

const ListLayout = memo(function ListLayout({
  groups,
  onOpen,
  select,
  collapsed,
  onToggle,
}: {
  groups: Groups;
  collapsed: ReadonlySet<string>;
  onToggle: (status: string) => void;
} & Opens) {
  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const [s, list] of groups) {
      out.push({ kind: 'group', status: s, count: list.length });
      if (!collapsed.has(s)) for (const task of list) out.push({ kind: 'task', task });
    }
    return out;
  }, [groups, collapsed]);
  const uids = useMemo(() => new Map(groups.map(([s, list]) => [s, list.map(uid)])), [groups]);
  const scroller = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => (rows[i].kind === 'group' ? 36 : 32),
    getItemKey: (i) =>
      rows[i].kind === 'group'
        ? `g:${(rows[i] as { status: string }).status}`
        : (rows[i] as { task: Task }).task.id,
    overscan: 8,
    // Render on React's schedule, not synchronously inside every scroll event.
    useFlushSync: false,
  });
  return (
    <div
      ref={scroller}
      data-bench-scroll
      className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2 [contain:strict]"
      role="list"
    >
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((item) => {
          const row = rows[item.index];
          return (
            <div
              key={item.key}
              className={cn(row.kind === 'group' && item.index > 0 && 'pt-1')}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: item.size,
                transform: `translateY(${item.start}px)`,
              }}
            >
              {row.kind === 'group' ? (
                <StatusHeader
                  status={row.status}
                  count={row.count}
                  collapsed={collapsed.has(row.status)}
                  onToggle={onToggle}
                  box={
                    <GroupBox select={select} ids={uids.get(row.status) ?? []} label={`Select ${statusLabel(row.status)}`} />
                  }
                />
              ) : (
                <TaskRow task={row.task} onOpen={onOpen} select={select} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
});

const Card = memo(function Card({ t, ...opens }: { t: Task } & Opens) {
  const row = useRow(t, opens);
  return (
    <ListRow
      role="listitem"
      {...row}
      className="bg-card shadow-hairline hover:bg-surface-hover h-auto flex-col items-stretch gap-1 rounded-[8px] px-2.5 py-2"
      title={
        <span className="flex flex-col gap-1">
          <span className="text-muted-foreground font-book flex items-center gap-1.5 text-[11px]">
            <RowBox select={opens.select} id={uid(t)} />
            <span className="tabular-nums" title={t.id}>{t.key ?? ''}</span>
            <span className="flex-1" />
            <PriorityGlyph priority={priority(t)} className="size-3" />
          </span>
          <span className="flex items-start gap-1.5">
            <StatusGlyph status={status(t)} className="mt-[3px] size-3" />
            <span className="line-clamp-2 leading-snug font-medium whitespace-normal">{title(t)}</span>
          </span>
          <Labels t={t} />
        </span>
      }
    />
  );
});

function Column({ s, list, onOpen, select }: { s: string; list: Task[] } & Opens) {
  const ids = useMemo(() => list.map(uid), [list]);
  const scroller = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({
    count: list.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => 76,
    getItemKey: (i) => list[i].id,
    gap: 4,
    overscan: 6,
    useFlushSync: false,
  });
  return (
    <section className="flex h-full w-64 shrink-0 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-1.5 px-2 text-[12px] font-medium">
        <StatusGlyph status={s} />
        {statusLabel(s)}
        <span className="text-muted-foreground font-book tabular-nums">{list.length}</span>
        <span className="ml-auto">
          <GroupBox select={select} ids={ids} label={`Select ${statusLabel(s)}`} />
        </span>
      </div>
      <div
        ref={scroller}
        data-bench-scroll
        className="min-h-0 flex-1 overflow-y-auto pb-2 [contain:strict]"
        role="list"
      >
        <div style={{ height: v.getTotalSize(), position: 'relative' }}>
          {v.getVirtualItems().map((item) => (
            <div
              key={item.key}
              data-index={item.index}
              ref={v.measureElement}
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                transform: `translateY(${item.start}px)`,
              }}
            >
              <Card t={list[item.index]} onOpen={onOpen} select={select} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const ColumnsLayout = memo(function ColumnsLayout({
  groups,
  onOpen,
  select,
}: { groups: Groups } & Opens) {
  return (
    <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto px-2 pb-0">
      {groups.map(([s, list]) => (
        <Column key={s} s={s} list={list} onOpen={onOpen} select={select} />
      ))}
    </div>
  );
});
