import type { StatusDef, Task } from './core';
import {
  isDoneType,
  orderedStatuses,
  statusLabel,
  statusTone,
  statusType,
} from './statuses';
import type { Tone } from './theme';
import { isWork, priorityRank, textField } from './tasks';

// A project's board as a phone reads it: a column per status in the
// project's order, one shown at a time. Pure, so the rules are tested
// without a screen.

/** Finished tasks a done column shows, newest first; older ones stay on
 *  the Mac. */
export const DONE_SHOWN = 20;

export interface BoardCard {
  id: string;
  title: string;
  /** DIS-12 · High: what is known about it, in one line. */
  detail: string;
  status: string;
}

export interface BoardColumn {
  status: string;
  label: string;
  tone: Tone;
  /** Done or canceled: newest first, and capped. */
  done: boolean;
  cards: BoardCard[];
  /** Cards past the cap, not shown. */
  more: number;
}

function toCard(task: Task): BoardCard {
  const priority = textField(task.fields, 'priority');
  return {
    id: task.id,
    title: textField(task.fields, 'title').trim() || 'Untitled',
    detail: [
      task.key ?? null,
      priority === '' || priority === 'none' ? null : statusLabel(priority),
    ]
      .filter((part) => part !== null)
      .join(' · '),
    status: textField(task.fields, 'status'),
  };
}

/**
 * The board's columns: every status the project has, in its order, then any
 * status it no longer lists that still holds tasks. Containers and archived
 * tasks are not cards. Open columns run most urgent first; done ones newest
 * first, `doneShown` at most.
 */
export function boardColumns(
  tasks: readonly Task[],
  statuses: readonly StatusDef[],
  doneShown = DONE_SHOWN
): BoardColumn[] {
  const byStatus = new Map<string, Task[]>();
  for (const task of tasks) {
    if (!isWork(task)) continue;
    const status = textField(task.fields, 'status');
    const column = byStatus.get(status);
    if (column === undefined) byStatus.set(status, [task]);
    else column.push(task);
  }
  const order = new Set([
    ...orderedStatuses(statuses).map((s) => s.name),
    ...byStatus.keys(),
  ]);
  return [...order].map((status) => {
    const done = isDoneType(statusType(status, statuses));
    const updated = (t: Task) => textField(t.fields, 'updated');
    const sorted = (byStatus.get(status) ?? []).sort((a, b) =>
      done
        ? updated(b).localeCompare(updated(a))
        : priorityRank(textField(a.fields, 'priority')) -
            priorityRank(textField(b.fields, 'priority')) ||
          updated(b).localeCompare(updated(a))
    );
    const shown = done ? sorted.slice(0, doneShown) : sorted;
    return {
      status,
      label: statusLabel(status),
      tone: statusTone(status, statuses),
      done,
      cards: shown.map(toCard),
      more: sorted.length - shown.length,
    };
  });
}

/** The column to open on: work under way, else the first with anything,
 *  else the first. */
export function firstColumn(
  columns: readonly BoardColumn[],
  statuses: readonly StatusDef[]
): BoardColumn | undefined {
  const filled = columns.filter((c) => c.cards.length > 0);
  return (
    filled.find((c) => statusType(c.status, statuses) === 'started') ??
    filled[0] ??
    columns[0]
  );
}
