// The Board: a project's tasks by status, as a grouped list or as columns.
// Same data and filters as defaults/mods/board (project, words, priority),
// drawn with the old desktop app's list rows, group headers and pills. Both
// layouts are virtualized, so a board of thousands scrolls like one of ten.
import { useVirtualizer } from '@tanstack/react-virtual';
import { ColumnsIcon, ListIcon, SearchIcon } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';

import {
  PriorityGlyph,
  PRIORITIES,
  STATUS_ORDER,
  StatusGlyph,
  statusLabel,
  statusTint,
} from '@/components/task-glyphs';
import { TaskSheet } from '@/components/TaskSheet';
import { type Task, useProjects, useTasks } from '@/core/store';
import { cn } from '@/lib/utils';
import { GroupHeader } from '@/ui/ai/group-header';
import { ListRow } from '@/ui/ai/list-row';
import { LabelPill } from '@/ui/ai/pill';
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/ui/input-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';

type Mode = 'list' | 'columns';

function saved<T extends string>(key: string, fallback: T): T {
  try {
    return (localStorage.getItem(`board.${key}`) as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(`board.${key}`, value);
  } catch {}
}

const field = (t: Task, k: string) => t.fields[k] as unknown;
const title = (t: Task) => String(field(t, 'title') ?? t.id);
const status = (t: Task) => String(field(t, 'status') ?? 'backlog');
const priority = (t: Task) => String(field(t, 'priority') ?? 'none');
const labels = (t: Task) => (Array.isArray(field(t, 'labels')) ? (field(t, 'labels') as string[]) : []);

function groupByStatus(tasks: Task[]) {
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

export function Board() {
  const projects = useProjects();
  const all = useTasks();
  const [projectId, setProjectId] = useState<string>(() => saved('project', ''));
  const [mode, setMode] = useState<Mode>(() => saved<Mode>('mode', 'list'));
  const [words, setWords] = useState<string>(() => saved('words', ''));
  const [prio, setPrio] = useState<string>(() => saved('priority', 'any'));
  const [open, setOpen] = useState<Task | null>(null);

  const project = projects.find((p) => p.id === projectId || p.name === projectId) ?? projects[0];
  const tasks = useMemo(() => {
    const w = words.trim().toLowerCase();
    return all.filter(
      (t) =>
        t.project === project?.id &&
        (field(t, 'kind') ?? 'task') === 'task' &&
        (prio === 'any' || priority(t) === prio) &&
        (w === '' || title(t).toLowerCase().includes(w) || t.id.includes(w))
    );
  }, [all, project?.id, words, prio]);
  const groups = useMemo(() => groupByStatus(tasks), [tasks]);

  if (projects.length === 0) {
    return (
      <div className="text-muted-foreground p-6 text-[13px]">
        No projects yet. Add one with <code>dispatch-core project add &lt;folder&gt;</code>.
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex h-11 shrink-0 items-center gap-2 px-3 shadow-hairline-bottom">
        <Select
          value={project?.id ?? ''}
          onValueChange={(v) => {
            setProjectId(String(v));
            save('project', String(v));
          }}
        >
          <SelectTrigger size="sm" aria-label="Project">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {projects.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name ?? p.id}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-muted-foreground font-book text-[12px] tabular-nums">
          {tasks.length} {tasks.length === 1 ? 'task' : 'tasks'}
        </span>
        <div className="flex-1" />
        <InputGroup className="h-7 w-56">
          <InputGroupAddon>
            <SearchIcon aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            value={words}
            onChange={(e) => {
              setWords(e.target.value);
              save('words', e.target.value);
            }}
            placeholder="Filter by words"
            aria-label="Filter by words"
          />
        </InputGroup>
        <Select
          value={prio}
          onValueChange={(v) => {
            setPrio(String(v));
            save('priority', String(v));
          }}
        >
          <SelectTrigger size="sm" aria-label="Priority">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any">Any priority</SelectItem>
            {PRIORITIES.map((p) => (
              <SelectItem key={p} value={p}>
                <PriorityGlyph priority={p} /> {p[0].toUpperCase() + p.slice(1)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <ToggleGroup
          value={[mode]}
          onValueChange={(v) => {
            const next = (v[0] as Mode | undefined) ?? mode;
            setMode(next);
            save('mode', next);
          }}
          aria-label="Layout"
          size="sm"
        >
          <ToggleGroupItem value="list" aria-label="List">
            <ListIcon />
          </ToggleGroupItem>
          <ToggleGroupItem value="columns" aria-label="Columns">
            <ColumnsIcon />
          </ToggleGroupItem>
        </ToggleGroup>
      </header>
      {mode === 'list' ? (
        <ListLayout groups={groups} onOpen={setOpen} />
      ) : (
        <ColumnsLayout groups={groups} onOpen={setOpen} />
      )}
      <TaskSheet task={open} projectName={project?.name ?? ''} onClose={() => setOpen(null)} />
    </div>
  );
}

type Groups = ReadonlyArray<readonly [string, Task[]]>;
type Row = { kind: 'group'; status: string; count: number } | { kind: 'task'; task: Task };

function TaskRow({ t, onOpen }: { t: Task; onOpen: (t: Task) => void }) {
  return (
    <ListRow
      role="listitem"
      leading={<PriorityGlyph priority={priority(t)} />}
      id={<span className="text-[12px]">{t.id}</span>}
      status={<StatusGlyph status={status(t)} />}
      title={title(t)}
      trailing={
        <span className="flex items-center gap-1">
          {labels(t).map((l) => (
            <LabelPill key={l} color="var(--status-backlog)">
              {l}
            </LabelPill>
          ))}
        </span>
      }
      onClick={() => onOpen(t)}
    />
  );
}

function ListLayout({ groups, onOpen }: { groups: Groups; onOpen: (t: Task) => void }) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const [s, list] of groups) {
      out.push({ kind: 'group', status: s, count: list.length });
      if (!collapsed.has(s)) for (const task of list) out.push({ kind: 'task', task });
    }
    return out;
  }, [groups, collapsed]);
  const scroller = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: (i) => (rows[i].kind === 'group' ? 36 : 36),
    overscan: 12,
  });
  return (
    <div ref={scroller} data-bench-scroll className="min-h-0 flex-1 overflow-y-auto px-2 py-1" role="list">
      <div style={{ height: v.getTotalSize(), position: 'relative' }}>
        {v.getVirtualItems().map((item) => {
          const row = rows[item.index];
          return (
            <div
              key={item.key}
              style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${item.start}px)` }}
            >
              {row.kind === 'group' ? (
                <GroupHeader
                  tint={statusTint(row.status)}
                  icon={<StatusGlyph status={row.status} />}
                  name={statusLabel(row.status)}
                  count={row.count}
                  collapsed={collapsed.has(row.status)}
                  onToggle={() =>
                    setCollapsed((c) => {
                      const n = new Set(c);
                      if (n.has(row.status)) n.delete(row.status);
                      else n.add(row.status);
                      return n;
                    })
                  }
                />
              ) : (
                <TaskRow t={row.task} onOpen={onOpen} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Card({ t, onOpen }: { t: Task; onOpen: (t: Task) => void }) {
  return (
    <div
      role="listitem"
      tabIndex={0}
      onClick={() => onOpen(t)}
      onKeyDown={(e) => e.key === 'Enter' && onOpen(t)}
      className="bg-card shadow-card rounded-card hover:bg-surface-hover flex cursor-pointer flex-col gap-1.5 px-3 py-2.5 text-[13px] transition-colors duration-100 outline-none"
    >
      <div className="text-muted-foreground font-book flex items-center gap-1.5 text-[12px]">
        <span className="tabular-nums">{t.id}</span>
        <span className="flex-1" />
        <PriorityGlyph priority={priority(t)} />
      </div>
      <div className="flex items-start gap-1.5">
        <StatusGlyph status={status(t)} className="mt-0.5" />
        <span className="line-clamp-2 font-medium">{title(t)}</span>
      </div>
      {labels(t).length > 0 && (
        <div className="flex flex-wrap gap-1">
          {labels(t).map((l) => (
            <LabelPill key={l} color="var(--status-backlog)">
              {l}
            </LabelPill>
          ))}
        </div>
      )}
    </div>
  );
}

function Column({ s, list, onOpen }: { s: string; list: Task[]; onOpen: (t: Task) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const v = useVirtualizer({
    count: list.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => 92,
    gap: 6,
    overscan: 6,
  });
  return (
    <section className="bg-surface-secondary rounded-card flex h-full w-72 shrink-0 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 px-3 text-[13px] font-medium">
        <StatusGlyph status={s} />
        {statusLabel(s)}
        <span className="text-muted-foreground font-book text-[12px] tabular-nums">{list.length}</span>
      </div>
      <div ref={scroller} data-bench-scroll className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-1.5" role="list">
        <div style={{ height: v.getTotalSize(), position: 'relative' }}>
          {v.getVirtualItems().map((item) => (
            <div
              key={item.key}
              data-index={item.index}
              ref={v.measureElement}
              style={{ position: 'absolute', top: 0, left: 0, right: 0, transform: `translateY(${item.start}px)` }}
            >
              <Card t={list[item.index]} onOpen={onOpen} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function ColumnsLayout({ groups, onOpen }: { groups: Groups; onOpen: (t: Task) => void }) {
  return (
    <div className={cn('flex min-h-0 flex-1 gap-2 overflow-x-auto p-2')}>
      {groups.map(([s, list]) => (
        <Column key={s} s={s} list={list} onOpen={onOpen} />
      ))}
    </div>
  );
}
