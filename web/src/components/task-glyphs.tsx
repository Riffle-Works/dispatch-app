// Status and priority marks, in Linear's vocabulary and the tokens' colours.
import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CircleIcon,
  CircleXIcon,
  EyeIcon,
  LoaderCircleIcon,
  SignalHighIcon,
  SignalLowIcon,
  SignalMediumIcon,
  TriangleAlertIcon,
  MinusIcon,
} from 'lucide-react';

import { cn } from '@/lib/utils';

/** Board order; others follow in the order first seen (as the GPUI board does). */
export const STATUS_ORDER = [
  'triage',
  'backlog',
  'todo',
  'draft',
  'ready',
  'in-progress',
  'working',
  'review',
  'done',
  'landed',
  'canceled',
  'dropped',
];

export const STATUS_LABEL: Record<string, string> = {
  triage: 'Triage',
  backlog: 'Backlog',
  todo: 'Todo',
  draft: 'Draft',
  ready: 'Ready',
  'in-progress': 'In progress',
  working: 'Working',
  review: 'In review',
  done: 'Done',
  landed: 'Landed',
  canceled: 'Canceled',
  dropped: 'Dropped',
};

export const statusLabel = (s: string) => STATUS_LABEL[s] ?? s;

const STATUS: Record<string, { icon: typeof CircleIcon; tone: string; spin?: boolean }> = {
  triage: { icon: CircleDashedIcon, tone: 'text-status-backlog' },
  backlog: { icon: CircleDashedIcon, tone: 'text-status-backlog' },
  todo: { icon: CircleIcon, tone: 'text-status-todo' },
  draft: { icon: CircleDashedIcon, tone: 'text-status-todo' },
  ready: { icon: CircleIcon, tone: 'text-status-progress' },
  'in-progress': { icon: CircleDotIcon, tone: 'text-status-progress' },
  working: { icon: LoaderCircleIcon, tone: 'text-status-progress' },
  review: { icon: EyeIcon, tone: 'text-status-green' },
  done: { icon: CircleCheckIcon, tone: 'text-status-done' },
  landed: { icon: CircleCheckIcon, tone: 'text-status-done' },
  canceled: { icon: CircleXIcon, tone: 'text-status-cancelled' },
  dropped: { icon: CircleXIcon, tone: 'text-status-cancelled' },
};

export const statusTint = (s: string) =>
  ({
    'in-progress': 'var(--status-progress)',
    working: 'var(--status-progress)',
    ready: 'var(--status-progress)',
    review: 'var(--status-green)',
    done: 'var(--status-done)',
    landed: 'var(--status-done)',
    todo: 'var(--status-todo)',
  })[s] ?? 'var(--status-backlog)';

export function StatusGlyph({ status, className }: { status: string; className?: string }) {
  const s = STATUS[status] ?? { icon: CircleIcon, tone: 'text-muted-foreground' };
  const Icon = s.icon;
  return (
    <Icon
      aria-label={statusLabel(status)}
      className={cn('size-3.5 shrink-0', s.tone, className)}
      strokeWidth={2}
    />
  );
}

export const PRIORITIES = ['urgent', 'high', 'medium', 'low', 'none'];

export function PriorityGlyph({ priority, className }: { priority?: string; className?: string }) {
  const p = priority ?? 'none';
  const Icon =
    p === 'urgent'
      ? TriangleAlertIcon
      : p === 'high'
        ? SignalHighIcon
        : p === 'medium'
          ? SignalMediumIcon
          : p === 'low'
            ? SignalLowIcon
            : MinusIcon;
  return (
    <Icon
      aria-label={`Priority ${p}`}
      className={cn(
        'size-3.5 shrink-0',
        p === 'urgent' ? 'text-priority-urgent' : 'text-muted-foreground',
        className
      )}
      strokeWidth={2}
    />
  );
}
