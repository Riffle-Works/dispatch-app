// Today's option lists, read from the store. Each picker uses these only when
// its caller passes no options; once the core has people (C1), a label
// registry (D1) and cycles (H1), callers pass those records instead.
import { useMemo } from 'react';

import { labelColor } from '@/components/colors';
import { projectColor } from '@/components/project-color';
import { useList, useProjects, useTasks } from '@/core/store';

import { labelsFromTasks, peopleFromTasks, type PropertyOption } from './model';

/** Everyone tasks are assigned to or created by, plus teammates. */
export function usePeopleOptions(me?: string): PropertyOption[] {
  const tasks = useTasks();
  const teammates = useList<{ address?: string }>('teammates');
  return useMemo(
    () => peopleFromTasks(tasks, teammates.map((t) => t.address ?? '').filter(Boolean), me),
    [tasks, teammates, me]
  );
}

/** Every label in use, most used first. */
export function useLabelOptions(): PropertyOption[] {
  const tasks = useTasks();
  return useMemo(() => labelsFromTasks(tasks, labelColor), [tasks]);
}

/** Registered projects. */
export function useProjectOptions(): PropertyOption[] {
  const projects = useProjects();
  return useMemo(
    () =>
      projects
        .map((p) => ({ value: p.id, label: p.name || p.id, keywords: [p.id], color: projectColor(projects, p.id) }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [projects]
  );
}

/** A project's milestones: its tasks of `kind: milestone`. */
export function useMilestoneOptions(project?: string): PropertyOption[] {
  const tasks = useTasks();
  return useMemo(
    () =>
      tasks
        .filter((t) => t.fields.kind === 'milestone' && (!project || t.project === project))
        .map((t) => {
          const due = t.fields.dueDate;
          return {
            value: t.id,
            label: String(t.fields.title ?? t.key ?? 'Untitled'),
            keywords: [t.id],
            detail: typeof due === 'string' ? due.slice(5) : undefined,
          };
        }),
    [tasks, project]
  );
}
