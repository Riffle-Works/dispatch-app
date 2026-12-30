// What a group is called and drawn with: its name, its mark and, for status
// groups, the tint the group bar picks up at its left edge.
import { CircleCheckIcon, CircleDashedIcon, CircleIcon, DiamondIcon, FolderIcon, InboxIcon } from 'lucide-react';
import { useCallback, type ReactNode } from 'react';

import { labelColor } from '@/components/colors';
import { cn } from '@/lib/utils';
import { PriorityGlyph, StatusGlyph, statusLabel, statusTint } from '@/components/task-glyphs';
import { useProjects, useTasks } from '@/core/store';
import { Dot, PersonAvatar, personName, priorityName } from '@/ui/properties';

import type { GroupField } from './model';

export interface GroupLook {
  name: string;
  icon: ReactNode;
  tint?: string;
}

const NONE_NAMES: Record<GroupField, string> = {
  progress: 'To do',
  status: 'No status',
  assignee: 'No assignee',
  priority: 'No priority',
  labels: 'No label',
  project: 'No project',
  milestone: 'No milestone',
  parent: 'No parent',
  none: 'All tasks',
};

/** A dot that pulses while an agent works: the Running group's mark, and a running row's. */
export function LiveDot({ className }: { className?: string }) {
  return (
    <span className={cn('relative flex size-2 shrink-0', className)}>
      <span className="bg-state-working absolute inset-0 animate-ping rounded-full opacity-60" />
      <span className="bg-state-working relative size-2 rounded-full" />
    </span>
  );
}

const PROGRESS: Record<string, GroupLook> = {
  needs: { name: 'Needs you', icon: <InboxIcon className="text-state-waiting" />, tint: 'var(--state-waiting-fg)' },
  running: { name: 'Running', icon: <LiveDot />, tint: 'var(--state-working-fg)' },
  todo: { name: 'To do', icon: <CircleIcon className="text-muted-foreground" /> },
  done: { name: 'Done', icon: <CircleCheckIcon className="text-muted-foreground" /> },
};

/** A function from a group key to its look, for one field. */
export function useGroupLook(field: GroupField) {
  const projects = useProjects();
  const tasks = useTasks();
  return useCallback(
    (key: string | null): GroupLook => {
      if (key === null) {
        return {
          name: NONE_NAMES[field],
          icon:
            field === 'assignee' ? (
              <PersonAvatar address={null} />
            ) : field === 'priority' ? (
              <PriorityGlyph priority="none" />
            ) : field === 'none' ? undefined : (
              <CircleDashedIcon className="text-muted-foreground" />
            ),
        };
      }
      switch (field) {
        case 'progress':
          return PROGRESS[key] ?? { name: key, icon: undefined };
        case 'status':
          return { name: statusLabel(key), icon: <StatusGlyph status={key} />, tint: statusTint(key) };
        case 'priority':
          return { name: priorityName(key), icon: <PriorityGlyph priority={key} /> };
        case 'assignee':
          return { name: personName(key), icon: <PersonAvatar address={key} /> };
        case 'labels':
          return { name: key, icon: <Dot color={labelColor(key)} /> };
        case 'project': {
          const p = projects.find((x) => x.id === key);
          return { name: p?.name || key, icon: <FolderIcon className="text-muted-foreground" /> };
        }
        case 'milestone':
        case 'parent': {
          const t = tasks.find((x) => x.id === key);
          return {
            name: t ? String(t.fields.title ?? key) : key,
            icon: field === 'milestone' ? <DiamondIcon className="text-muted-foreground" /> : <StatusGlyph status={String(t?.fields.status ?? 'todo')} />,
          };
        }
        default:
          return { name: key, icon: undefined };
      }
    },
    [field, projects, tasks]
  );
}
