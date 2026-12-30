// A project's colour, and the small square that carries it: the same one in the
// sidebar, the menus and beside a project's work. None is near a state's colour
// (red, amber, yellow, green), so a project never reads as failed or waiting.
import { type Project, useCore } from '@/core/store';
import { cn } from '@/lib/utils';

import { slotsOf } from './project-slots';

const SAVED = 'projects.colors';
const none: Project[] = [];

function saved(): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SAVED) ?? '{}');
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

let last: { projects: Project[]; slots: Record<string, number> } | null = null;

/** Every project's colour, worked out once per list and kept for the next launch. */
function slots(projects: Project[]): Record<string, number> {
  if (last?.projects === projects) return last.slots;
  const next = slotsOf(projects, last?.slots ?? saved());
  last = { projects, slots: next };
  if (projects.length > 0) {
    try {
      localStorage.setItem(SAVED, JSON.stringify(next));
    } catch {}
  }
  return next;
}

/** The colour of the project with this id, as CSS; undefined for no project of yours. */
export function projectColor(projects: Project[], id: string | null | undefined): string | undefined {
  const slot = id ? slots(projects)[id] : undefined;
  return slot === undefined ? undefined : `var(--project-color-${slot})`;
}

/** A project's square. `named`: its name is not beside it, so the hover and a screen reader say it. */
export function ProjectMark({ id, named = false, className }: { id: string | null | undefined; named?: boolean; className?: string }) {
  const color = useCore((s) => projectColor((s.lists.projects ?? none) as Project[], id));
  const name = useCore((s) => (named ? ((s.lists.projects ?? none) as Project[]).find((p) => p.id === id)?.name : undefined));
  if (named && !color) return null;
  return (
    <span
      {...(name ? { role: 'img', 'aria-label': name, title: name } : { 'aria-hidden': true })}
      className={cn('block size-2 shrink-0 rounded-[3px]', className)}
      style={{ background: color ?? 'var(--text-ghost)' }}
    />
  );
}
