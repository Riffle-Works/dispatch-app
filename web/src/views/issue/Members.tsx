// What a task holds, edited in place as Linear does: an issue's sub-issues,
// a project's milestones and issues, a milestone's issues, an initiative's
// projects. Every list is one `TaskList`: rows open their task, drag (or the
// row menu) reorders them by `sortOrder`, the menu renames or removes, and
// the header adds a new one or picks an existing one.
import { DiamondIcon, EllipsisIcon, PlusIcon, SearchIcon } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';

import { StatusGlyph } from '@/components/task-glyphs';
import type { Task } from '@/core/store';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/ui/dropdown-menu';
import { Input } from '@/ui/input';
import {
  DatePicker,
  PersonAvatar,
  PriorityPicker,
  PropertyMenu,
  PropertyTrigger,
  StatusPicker,
  type PropertyOption,
} from '@/ui/properties';

import { type IssueActions, type IssueData, list } from './data';
import { isContainer, issueParent, kindOf, leaveInitiative } from './place';
import { ProgressRing, Section, useRun } from './parts';

const DONE = new Set(['done', 'landed', 'canceled', 'cancelled', 'duplicate', 'dropped']);
const titleOf = (t: Task) => String(t.fields.title ?? t.key ?? 'Untitled');
const keyOf = (t: Task) => t.key || t.id;
/** The literal `none` is nobody. */
const assignee = (t: Task) => (typeof t.fields.assignee === 'string' && t.fields.assignee !== 'none' ? t.fields.assignee : null);
const option = (t: Task): PropertyOption => ({ value: t.id, label: titleOf(t), keywords: [t.id, t.key ?? ''], detail: keyOf(t) });

/** One action in a row's menu. */
type RowAction = { label: string; onClick: () => void; destructive?: boolean };

/** Inline title field: saves on ⏎ or blur, gives up on Esc. */
function TitleInput({ initial, placeholder, onDone }: { initial: string; placeholder: string; onDone: (title: string | null) => void }) {
  const [draft, setDraft] = useState(initial);
  const finish = () => onDone(draft.trim() && draft.trim() !== initial ? draft.trim() : null);
  return (
    <Input
      autoFocus
      value={draft}
      placeholder={placeholder}
      aria-label={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={finish}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish();
        if (e.key === 'Escape') onDone(null);
      }}
      className="h-7 flex-1 text-[13px]"
    />
  );
}

export function TaskList({
  title,
  items,
  count,
  noun,
  empty,
  actions,
  glyph,
  trailing,
  menu,
  onReorder,
  onRename,
  onCreate,
  pick,
  statuses,
}: {
  /** The project's statuses, for the rows' status pickers. */
  statuses?: readonly string[];
  title: string;
  items: Task[];
  count?: ReactNode;
  /** "sub-issue", "milestone": in labels. */
  noun: string;
  /** Shown when there are none; with none, the section hides until adding starts. */
  empty?: string;
  actions: IssueActions;
  /** The row's leading mark; a status picker by default. */
  glyph?: (t: Task) => ReactNode;
  trailing?: (t: Task) => ReactNode;
  menu?: (t: Task) => RowAction[];
  onReorder?: (id: string, to: number) => void;
  onRename?: (t: Task, title: string) => void;
  onCreate?: (title: string) => Promise<unknown>;
  /** "Add existing": the tasks it may take, and what taking one does. */
  pick?: { options: PropertyOption[]; onPick: (id: string) => void };
}) {
  const run = useRun();
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  if (items.length === 0 && !adding && !picking && empty === undefined) return null;

  const rowMenu = (t: Task, i: number): RowAction[] => [
    ...(onRename ? [{ label: 'Rename', onClick: () => setRenaming(t.id) }] : []),
    ...(onReorder && i > 0 ? [{ label: 'Move up', onClick: () => onReorder(t.id, i - 1) }] : []),
    ...(onReorder && i < items.length - 1 ? [{ label: 'Move down', onClick: () => onReorder(t.id, i + 1) }] : []),
    ...(menu?.(t) ?? []),
  ];

  const header = (
    <span className="relative flex items-center">
      {pick && (
        <>
          <Button variant="ghost" size="icon-xs" aria-label={`Add existing ${noun}`} onClick={() => setPicking(true)}>
            <SearchIcon />
          </Button>
          <PropertyMenu
            placeholder={`Add existing ${noun}…`}
            options={pick.options}
            open={picking}
            onOpenChange={setPicking}
            align="end"
            empty={`No ${noun}s to add`}
            onSelect={(id) => {
              setPicking(false);
              if (id) pick.onPick(id);
            }}
            trigger={<PropertyTrigger variant="icon" label="" tabIndex={-1} aria-hidden className="pointer-events-none absolute inset-0 size-6 opacity-0" />}
          />
        </>
      )}
      {onCreate && (
        <Button variant="ghost" size="icon-xs" aria-label={`Add ${noun}`} onClick={() => setAdding(true)}>
          <PlusIcon />
        </Button>
      )}
    </span>
  );

  return (
    <Section title={title} count={count ?? (items.length > 0 ? items.length : undefined)} actions={header}>
      <div className="flex flex-col" role="list" aria-label={title}>
        {items.length === 0 && !adding && empty && <p className="text-muted-foreground font-book px-1.5 py-1 text-[12px]">{empty}</p>}
        {items.map((t, i) => {
          const acts = rowMenu(t, i);
          return (
            <div
              key={t.id}
              role="listitem"
              draggable={!!onReorder && renaming !== t.id}
              onDragStart={(e) => {
                setDragging(t.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => {
                setDragging(null);
                setOver(null);
              }}
              onDragOver={(e) => {
                if (!dragging) return;
                e.preventDefault();
                setOver(i);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragging && onReorder) onReorder(dragging, i);
                setDragging(null);
                setOver(null);
              }}
              className={cn(
                'group hover:bg-surface-hover flex h-8 items-center gap-2 rounded-[6px] pr-1 pl-1.5',
                dragging === t.id && 'opacity-50',
                over === i && dragging !== t.id && 'shadow-[inset_0_2px_0_var(--primary)]'
              )}
            >
              {glyph ? (
                glyph(t)
              ) : (
                <StatusPicker
                  variant="icon"
                  value={String(t.fields.status ?? 'backlog')}
                  statuses={statuses}
                  onChange={(status) => void run('Status not changed', actions.setOther(t, { status }))}
                />
              )}
              {renaming === t.id ? (
                <TitleInput
                  initial={titleOf(t)}
                  placeholder={`${noun[0].toUpperCase()}${noun.slice(1)} name`}
                  onDone={(name) => {
                    setRenaming(null);
                    if (name) onRename?.(t, name);
                  }}
                />
              ) : (
                <Button
                  variant="ghost"
                  size="xs"
                  onClick={() => actions.open(t.id)}
                  className="text-foreground hover:text-foreground h-7 min-w-0 flex-1 justify-start gap-2 px-0 text-[13px] font-normal"
                >
                  {/* Containers have no issue key; their id says nothing. */}
                  {!isContainer(t) && (
                    <span className="text-muted-foreground font-book w-(--row-id) shrink-0 truncate text-left text-[12px] tabular-nums">{keyOf(t)}</span>
                  )}
                  <span className="truncate">{titleOf(t)}</span>
                </Button>
              )}
              {trailing?.(t)}
              {acts.length > 0 && (
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`${titleOf(t)} actions`}
                        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100"
                      />
                    }
                  >
                    <EllipsisIcon />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    {acts.map((a, j) => (
                      <span key={a.label} className="contents">
                        {a.destructive && j > 0 && <DropdownMenuSeparator />}
                        <DropdownMenuItem variant={a.destructive ? 'destructive' : undefined} onClick={a.onClick}>
                          {a.label}
                        </DropdownMenuItem>
                      </span>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          );
        })}
        {adding && onCreate && (
          <div className="flex h-8 items-center gap-2 pl-1.5">
            <StatusGlyph status="backlog" />
            <TitleInput
              initial=""
              placeholder={`${noun[0].toUpperCase()}${noun.slice(1)} title`}
              onDone={(name) => {
                setAdding(false);
                if (name) void run(`${noun} not created`, onCreate(name));
              }}
            />
          </div>
        )}
      </div>
    </Section>
  );
}

/** Priority and assignee at a row's end, as Linear's sub-issue rows have them. */
function IssueTrailing({ t, actions }: { t: Task; actions: IssueActions }) {
  const run = useRun();
  return (
    <span className="flex items-center gap-0.5">
      <PriorityPicker
        variant="icon"
        value={String(t.fields.priority ?? 'none')}
        onChange={(priority) => void run('Priority not changed', actions.setOther(t, { priority }))}
      />
      <PersonAvatar address={assignee(t)} />
    </span>
  );
}

/** Issues (not containers) other than these, for "add existing". */
function issueOptions(data: IssueData, except: Set<string>) {
  return data.siblings.filter((x) => !isContainer(x) && !except.has(x.id)).map(option);
}

// ---------------------------------------------------------------- an issue

export function SubIssues({ data, actions }: { data: IssueData; actions: IssueActions }) {
  const run = useRun();
  const kids = data.children;
  const done = kids.filter((c) => DONE.has(String(c.fields.status))).length;
  // Its own ancestors may not become its sub-issues.
  const ancestors = useMemo(() => {
    const out = new Set([data.task.id]);
    let p = data.issueParent;
    while (p && !out.has(p.id)) {
      out.add(p.id);
      p = issueParent(data.siblings, p);
    }
    return out;
  }, [data.task.id, data.issueParent, data.siblings]);
  // Taken out, a sub-issue goes where this issue is: its project.
  const home = data.project?.id ?? null;
  return (
    <TaskList
      title="Sub-tasks"
      noun="sub-task"
      items={kids}
      actions={actions}
      statuses={data.statuses}
      count={
        kids.length > 0 && (
          <span className="inline-flex items-center gap-1">
            <ProgressRing done={done} total={kids.length} />
            {done}/{kids.length}
          </span>
        )
      }
      trailing={(t) => <IssueTrailing t={t} actions={actions} />}
      onReorder={(id, to) => void run('Not moved', actions.reorder(kids, id, to))}
      menu={(t) => [
        { label: 'Remove from parent', onClick: () => void run('Not removed', actions.setOther(t, { parent: home })) },
        { label: 'Delete', destructive: true, onClick: () => void run('Not deleted', actions.remove(t)) },
      ]}
      onCreate={(title) => actions.createSubIssue(title)}
      pick={{
        options: issueOptions(data, new Set([...ancestors, ...kids.map((k) => k.id)])),
        onPick: (id) => {
          const t = data.siblings.find((x) => x.id === id);
          if (t) void run('Not added', actions.setOther(t, { parent: data.task.id }));
        },
      }}
    />
  );
}

// ---------------------------------------------------------------- a project

export function ProjectMilestones({ data, actions }: { data: IssueData; actions: IssueActions }) {
  const run = useRun();
  const ms = data.members.milestones;
  return (
    <TaskList
      title="Milestones"
      noun="milestone"
      items={ms}
      empty="No milestones."
      actions={actions}
      glyph={() => <DiamondIcon className="text-muted-foreground size-3.5 shrink-0" />}
      trailing={(t) => (
        <DatePicker
          variant="chip"
          className="h-6 w-28 justify-start border-transparent"
          value={typeof t.fields.dueDate === 'string' ? t.fields.dueDate : null}
          onChange={(dueDate) => void run('Date not changed', actions.setOther(t, { dueDate }))}
        />
      )}
      onReorder={(id, to) => void run('Not moved', actions.reorder(ms, id, to))}
      onRename={(t, title) => void run('Not renamed', actions.setOther(t, { title }))}
      menu={(t) => [{ label: 'Delete milestone', destructive: true, onClick: () => void run('Not deleted', actions.remove(t)) }]}
      onCreate={(title) => {
        const last = ms.at(-1)?.fields.sortOrder;
        return actions.create({ title, kind: 'milestone', parent: data.task.id, sortOrder: typeof last === 'number' ? last + 1 : ms.length + 1 });
      }}
    />
  );
}

/** A project's or milestone's issues: add new, add existing, take out. */
export function ContainerIssues({ data, actions }: { data: IssueData; actions: IssueActions }) {
  const run = useRun();
  const issues = data.members.issues;
  const isProject = data.kind === 'project';
  const where = isProject ? 'project' : 'milestone';
  return (
    <TaskList
      title="Tasks"
      noun="task"
      items={issues}
      empty="No tasks."
      actions={actions}
      statuses={data.statuses}
      trailing={(t) => <IssueTrailing t={t} actions={actions} />}
      menu={(t) => [
        { label: `Remove from ${where}`, onClick: () => void run('Not removed', actions.place(where, null, t)) },
      ]}
      onCreate={(title) =>
        actions.create(isProject ? { title, parent: data.task.id } : { title, parent: data.task.id, milestone: data.task.id })
      }
      pick={{
        // Sub-issues follow their parent issue, so only top-level issues move.
        options: issueOptions(data, new Set(issues.map((x) => x.id))).filter((o) => {
          const t = data.siblings.find((x) => x.id === o.value);
          return t && !issueParent(data.siblings, t);
        }),
        onPick: (id) => {
          const t = data.siblings.find((x) => x.id === id);
          if (t) void run('Not added', actions.place(where, data.task.id, t));
        },
      }}
    />
  );
}

// ---------------------------------------------------------------- an initiative

export function InitiativeProjects({ data, actions }: { data: IssueData; actions: IssueActions }) {
  const run = useRun();
  const ps = data.members.projects;
  const id = data.task.id;
  return (
    <TaskList
      title="Projects"
      noun="project"
      items={ps}
      empty="No projects."
      actions={actions}
      statuses={data.statuses}
      trailing={(t) => <PersonAvatar address={assignee(t)} />}
      onReorder={(pid, to) => void run('Not moved', actions.reorder(ps, pid, to))}
      menu={(t) => [{ label: 'Remove from initiative', onClick: () => void run('Not removed', actions.setOther(t, leaveInitiative(t, id))) }]}
      onCreate={(title) => actions.create({ title, kind: 'project', initiatives: [id] })}
      pick={{
        options: data.containers.projects.filter((p) => !ps.some((x) => x.id === p.id)).map(option),
        onPick: (pid) => {
          const t = data.siblings.find((x) => x.id === pid);
          if (t) void run('Not added', actions.setOther(t, { initiatives: [...new Set([...list(t.fields.initiatives), id])] }));
        },
      }}
    />
  );
}

/** The sections a task's kind holds, above its relations. */
export function MemberSections({ data, actions }: { data: IssueData; actions: IssueActions }) {
  switch (kindOf(data.task)) {
    case 'project':
      return (
        <>
          <ProjectMilestones data={data} actions={actions} />
          <ContainerIssues data={data} actions={actions} />
        </>
      );
    case 'milestone':
      return <ContainerIssues data={data} actions={actions} />;
    case 'initiative':
      return <InitiativeProjects data={data} actions={actions} />;
    default:
      return <SubIssues data={data} actions={actions} />;
  }
}
