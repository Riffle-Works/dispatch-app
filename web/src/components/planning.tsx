// What the planning panels (`week`, `allocation`, `timeline`) share: the
// words and colours of a milestone's standing, dates and points in words, the
// project picker, opening a task, and reading a `planning.*` method again
// whenever the board changes (keeping the last answer meanwhile).
import { useEffect, useRef, useState } from 'react';

import { call, type Project, useCoreEvent, useProjects } from '@/core/store';
export { useTaskKeys } from '@/core/store';
import type { CoreMethod, CoreMethods } from '@/core/methods.gen';
import { cn } from '@/lib/utils';
import { panel } from '@/shell/registry';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { openTaskModal } from '@/shell/task-modal';

export type Standing = 'overdue' | 'on_track' | 'empty' | 'complete' | 'unscheduled' | 'at_risk';

/** Each standing's words and colour, as the GPUI mods say them. */
export const HEALTH: Record<Standing, [string, string]> = {
  on_track: ['on track', 'var(--green)'],
  at_risk: ['at risk', 'var(--amber)'],
  overdue: ['overdue', 'var(--red)'],
  unscheduled: ['no date', 'var(--text-ghost)'],
  complete: ['complete', 'var(--status-done)'],
  empty: ['no tasks', 'var(--text-ghost)'],
};
export const health = (s?: string | null): [string, string] =>
  HEALTH[(s ?? '') as Standing] ?? [s ?? '', 'var(--text-ghost)'];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthName = (m: number) => MONTHS[m];
/** `2026-11-05` as `Nov 5`. */
export const day = (s?: string | null) => (s ? `${MONTHS[Number(s.slice(5, 7)) - 1]} ${Number(s.slice(8, 10))}` : '');
/** Days left in words, short. */
export function left(n?: number | null) {
  if (n === null || n === undefined) return '';
  if (n < 0) return `${-n}d overdue`;
  return n === 0 ? 'due today' : `${n}d left`;
}
/** Points, `3 pts` / `1 pt` / `2.5 pts`. */
export const pts = (n: number) => `${Number.isInteger(n) ? n : n.toFixed(1)} pt${n === 1 ? '' : 's'}`;
/** `human:wyat` as `wyat`. */
export const person = (p?: string | null) => (p ?? '').replace(/^human:/, '');

/** A standing's 8px dot. */
export function HealthDot({ status, className }: { status?: string | null; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('size-2 shrink-0 rounded-full', className)}
      style={{ background: health(status)[1] }}
    />
  );
}

/** A thin bar filled to `share` (0 to 1). */
export function Bar({ share, color, className }: { share: number; color?: string; className?: string }) {
  const w = Math.round(Math.max(0, Math.min(1, share)) * 100);
  return (
    <span className={cn('bg-surface-selected block h-1 overflow-hidden rounded-full', className)}>
      <span className="block h-full rounded-full" style={{ width: `${w}%`, background: color ?? 'var(--status-done)' }} />
    </span>
  );
}

/** Done out of scope: a bar and `2/6`. */
export function Meter({ completed, scope, className }: { completed: number; scope: number; className?: string }) {
  return (
    <span className={cn('flex shrink-0 items-center gap-2', className)}>
      <Bar share={scope > 0 ? completed / scope : 0} className="w-12" />
      <span className="text-muted-foreground font-book w-8 text-[11px] tabular-nums">
        {completed}/{scope}
      </span>
    </span>
  );
}

/** A row's key cell: the task's key, its id only in the hover; nothing without a key. */
export const keyCell = (keys: ReadonlyMap<string, string>, id: string) => {
  const k = keys.get(id);
  return k === undefined ? undefined : (
    <span className="text-[12px]" title={id}>
      {k}
    </span>
  );
};

/** Opens a task or container in the task modal, over the page you are on. */
export function openTask(project: string, id: string) {
  openTaskModal(project, id);
}

/** The dispatch project a planning panel reads: `args.project`, else the last one picked
 * (`<name>.project`), else the first. */
export function useProjectPick(name: string, asked?: string) {
  const projects = useProjects();
  const [picked, setPicked] = useState<string | null>(() => {
    try {
      return localStorage.getItem(`${name}.project`);
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (asked) setPicked(asked);
  }, [asked]);
  const project: Project | undefined =
    projects.find((p) => p.id === picked || p.name === picked) ?? projects[0];
  const pick = (id: string) => {
    setPicked(id);
    try {
      localStorage.setItem(`${name}.project`, id);
    } catch {}
  };
  return { projects, project, pick };
}

/** The project picker for a panel header; nothing when there is only one project. */
export function ProjectSelect({
  projects,
  value,
  onChange,
}: {
  projects: Project[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (projects.length < 2) return null;
  return (
    <Select value={value} onValueChange={(v) => v && onChange(v)}>
      <SelectTrigger size="sm" aria-label="Project">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {projects.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            {p.name || 'Unnamed project'}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const BOARD_EVENTS = ['task.', 'project.', 'planning.'];

/** Calls `method` with `params` (skipped while `params` is null), again on every board
 * change (debounced) and whenever `params` or `bump` changes. Keeps the last answer for
 * the same params while the next one comes; never shows another question's answer. */
export function usePlanning<M extends CoreMethod>(
  method: M,
  params: CoreMethods[M]['params'] | null,
  bump = 0
) {
  const key = params === null ? null : JSON.stringify(params);
  const [data, setData] = useState<{ key: string; value: CoreMethods[M]['result'] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useCoreEvent(BOARD_EVENTS, () => {
    if (timer.current !== null) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      setTick((n) => n + 1);
    }, 250);
  });
  useEffect(() => () => void (timer.current !== null && clearTimeout(timer.current)), []);
  useEffect(() => {
    if (key === null) return;
    let live = true;
    call(method, JSON.parse(key)).then(
      (value) => {
        if (!live) return;
        setData({ key, value });
        setError(null);
      },
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e))
    );
    return () => {
      live = false;
    };
  }, [method, key, tick, bump]);
  return { data: data !== null && data.key === key ? data.value : null, error };
}
