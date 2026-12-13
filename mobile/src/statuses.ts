import type { StatusDef } from './core';
import type { Tone } from './theme';

// A project's statuses as the phone shows them: in the project's order, as
// a word and a colour. A status's type (Linear's: backlog, started, ...)
// decides its colour, so a project's own names read like the built-in ones.

/** The built-in pipeline's types, for a status the project does not list. */
const BUILT_IN: Record<string, string> = {
  draft: 'backlog',
  ready: 'unstarted',
  working: 'started',
  review: 'started',
  landing: 'started',
  landed: 'completed',
  dropped: 'canceled',
};

/** `status`'s type: the project's word for it, else the built-in one, else
 *  `backlog`. */
export function statusType(
  status: string,
  statuses: readonly StatusDef[]
): string {
  return (
    statuses.find((s) => s.name === status)?.type ??
    BUILT_IN[status] ??
    'backlog'
  );
}

/** Whether a status type is finished work: done or canceled. */
export const isDoneType = (type: string): boolean =>
  type === 'completed' || type === 'canceled';

/** A status's colour: live work blue, review green, triage amber (waiting
 *  on you), the rest gray, as the Mac's board draws them. */
export function statusTone(
  status: string,
  statuses: readonly StatusDef[]
): Tone {
  if (status === 'review') return 'green';
  switch (statusType(status, statuses)) {
    case 'started':
      return 'blue';
    case 'triage':
      return 'amber';
    default:
      return 'gray';
  }
}

/** `in-progress` as "In progress"; a name already written out stays. */
export function statusLabel(status: string): string {
  const words = status.split(/[-_]/).filter(Boolean).join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A status as a chip. */
export function statusChip(
  status: string,
  statuses: readonly StatusDef[]
): { label: string; tone: Tone } {
  return { label: statusLabel(status), tone: statusTone(status, statuses) };
}

/** The statuses in the project's order: by `position` where given, else as
 *  listed. */
export function orderedStatuses(statuses: readonly StatusDef[]): StatusDef[] {
  return statuses
    .map((s, i) => ({ s, at: s.position ?? i }))
    .sort((a, b) => a.at - b.at)
    .map(({ s }) => s);
}
