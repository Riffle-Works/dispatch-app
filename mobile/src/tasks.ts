import type { Project, Run, StatusDef, Task } from './core';
import { isLive } from './runs';
import { isDoneType, statusType } from './statuses';

/** A task as typed on the phone: its title, and the rest as its body. */
interface CreateInput {
  title: string;
  description?: string;
}

// Starting work from the phone: what a typed note becomes as a task, and what
// a `dispatch-remote://task/new` link may put in the New task form.

/** Longest title the phone writes; the rest of a long first line goes to the
 *  description, so nothing typed is lost. */
const TITLE_MAX = 120;

/** Most text a link may put in the form. A link is a URL someone else can
 *  craft, so it fills in a draft to read, never a whole document. */
const LINK_TEXT_MAX = 4000;

type TaskFromText =
  | { ok: true; input: CreateInput }
  | { ok: false; error: string };

/**
 * A task out of what was typed on the New task screen. The first line is the
 * title and everything after it the description, the way a note or a commit
 * message reads. A first line longer than a title is cut at a word and kept
 * whole at the top of the description.
 */
export function taskFromText(text: string): TaskFromText {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const first = lines.findIndex((line) => line.trim() !== '');
  if (first === -1)
    return { ok: false, error: 'Write what the task is first.' };
  // A note app's heading or bullet is not part of the title.
  const head = lines[first]!.trim().replace(/^(#+|[-*•])\s+/, '');
  const rest = lines
    .slice(first + 1)
    .join('\n')
    .trim();
  const title = shorten(head);
  const description = [title === head ? '' : head, rest]
    .filter((part) => part !== '')
    .join('\n\n');
  return {
    ok: true,
    input: description === '' ? { title } : { title, description },
  };
}

function shorten(line: string): string {
  if (line.length <= TITLE_MAX) return line;
  const cut = line.slice(0, TITLE_MAX - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > TITLE_MAX / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/**
 * The New task form's starting text from a link's params, as expo-router
 * hands them over (already decoded). An iOS Shortcut on the share sheet sends
 * `title` and `url` for a Safari page, or `text` for anything else. The page
 * title becomes the first line and its address the description.
 */
export function draftFromParams(
  params: Partial<Record<string, string | string[]>>
): string {
  const one = (name: string) => {
    const value = params[name];
    return typeof value === 'string' ? value.trim() : '';
  };
  const parts = [one('title'), one('text'), one('url')].filter(
    (part, i, all) => part !== '' && all.indexOf(part) === i
  );
  return parts.join('\n\n').slice(0, LINK_TEXT_MAX);
}

// Browsing tasks from the phone: a task's fields as a row reads them, which
// tasks the Tasks tab lists, and in what order.

/** The priorities, most urgent first, as the core names them. */
const PRIORITIES = ['urgent', 'high', 'medium', 'low', 'none'] as const;

/** Where a priority sorts: unknown ones go with `none`. */
export function priorityRank(priority: string): number {
  const at = PRIORITIES.indexOf(priority as (typeof PRIORITIES)[number]);
  return at === -1 ? PRIORITIES.length - 1 : at;
}

/** A field as text, or '' when it is missing or not text. */
export function textField(
  fields: Record<string, unknown>,
  name: string
): string {
  const value = fields[name];
  return typeof value === 'string' ? value : '';
}

/** Whether a task is work a list shows: not a container, not archived. */
export function isWork(task: Task): boolean {
  const kind = textField(task.fields, 'kind');
  return (kind === '' || kind === 'task') && !task.fields.archivedAt;
}

/** A task as one row of the Tasks tab reads it. */
export interface TaskRow {
  project: string;
  projectName: string;
  id: string;
  /** `DIS-12`, or null for a task made before keys. */
  key: string | null;
  title: string;
  status: string;
  priority: string;
  /** When it last changed, as ISO text. */
  updated: string;
}

/** A task's row in the project named `projectName`. */
export function taskRow(task: Task, projectName: string): TaskRow {
  const priority = textField(task.fields, 'priority');
  return {
    project: task.project,
    projectName,
    id: task.id,
    key: task.key ?? null,
    title: textField(task.fields, 'title').trim() || 'Untitled',
    status: textField(task.fields, 'status'),
    priority: priority === '' ? 'none' : priority,
    updated: textField(task.fields, 'updated'),
  };
}

/** Each project's open tasks, as the Tasks tab reads them. */
export interface ProjectTasks {
  project: Project;
  statuses: StatusDef[];
  tasks: Task[];
  /** The last read of it failed: the rest is what the phone had before. */
  failed?: true;
}

/**
 * The open tasks of every project (or of `only`), most urgent first and the
 * newest first within a priority. Containers, archived tasks and tasks in a
 * done or canceled status are left out.
 */
export function openTasks(
  lists: readonly ProjectTasks[],
  only: string | null = null
): TaskRow[] {
  return lists
    .filter((l) => only === null || l.project.id === only)
    .flatMap((l) =>
      l.tasks
        .filter(
          (t) =>
            isWork(t) &&
            !isDoneType(statusType(textField(t.fields, 'status'), l.statuses))
        )
        .map((t) => taskRow(t, l.project.name))
    )
    .sort(
      (a, b) =>
        priorityRank(a.priority) - priorityRank(b.priority) ||
        b.updated.localeCompare(a.updated)
    );
}

/** Rows split by project, in the order the projects come, empty ones left
 *  out: a SectionList's sections. */
export function byProject(
  rows: readonly TaskRow[],
  projects: readonly Project[]
): { project: string; title: string; data: TaskRow[] }[] {
  return projects.flatMap((p) => {
    const data = rows.filter((r) => r.project === p.id);
    return data.length === 0 ? [] : [{ project: p.id, title: p.name, data }];
  });
}

/** What a task is called on screen: its key, else its title. Never its id. */
export function taskName(task: Task): string {
  return task.key ?? (textField(task.fields, 'title').trim() || 'Task');
}

/** A task's runs, newest first. */
export function runsOf(
  runs: readonly Run[],
  project: string,
  id: string
): Run[] {
  return runs
    .filter((r) => r.project === project && r.task === id)
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
}

/** Whether Start makes sense: no run of it is live and it is not done. */
export function canStart(
  status: string,
  statuses: readonly StatusDef[],
  runs: readonly Run[]
): boolean {
  return !isDoneType(statusType(status, statuses)) && !runs.some(isLive);
}
