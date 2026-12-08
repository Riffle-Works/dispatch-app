// What a group is called and drawn with: its name, its mark and, for status
// groups, the tint the group bar picks up at its left edge.
import { CircleDashedIcon, DiamondIcon, FolderIcon } from 'lucide-react';
import { useCallback, type ReactNode } from 'react';

import { labelColor } from '@/components/colors';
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
  status: 'No status',
  assignee: 'No assignee',
  priority: 'No priority',
  labels: 'No label',
  project: 'No project',
  milestone: 'No milestone',
  parent: 'No parent',
  none: 'All issues',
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
