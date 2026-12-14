// The issue list's data: one `task.query` for the display, asked again once
// a burst of task events (the store's tasks changing) settles, and the display itself,
// kept per viewer. Edits go through `task.set`; a drop shows at once
// (`moveInResult`) and the next answer confirms it.
import { useCallback, useEffect, useRef, useState } from 'react';

import { call, type Task, useTasks } from '@/core/store';
import type { CoreMethods } from '@/core/methods.gen';
import { useDebounced } from '@/lib/debounce';

import { type Change, type Display, type Drop, moveInResult, normalizeDisplay, queryParams } from './model';

export type Issue = CoreMethods['task.query']['result']['tasks'][number];
export type Answer = CoreMethods['task.query']['result'];

const KEY = 'tasks.display';

/** The display popover's state, saved in localStorage (`tasks.display`). A
 *  display saved before Tasks grouped by progress keeps its settings but
 *  takes the new grouping once. */
export function useDisplay(initial?: unknown) {
  const [display, setDisplay] = useState<Display>(() => {
    if (initial) return normalizeDisplay(initial);
    try {
      const saved = localStorage.getItem(KEY);
      if (saved !== null) return normalizeDisplay(JSON.parse(saved));
      const old = JSON.parse(localStorage.getItem('issues.display') ?? 'null') as Record<string, unknown> | null;
      return normalizeDisplay(old ? { ...old, group: 'progress' } : null);
    } catch {
      return normalizeDisplay(null);
    }
  });
  const update = useCallback((patch: Partial<Display>) => {
    setDisplay((d) => {
      const next = normalizeDisplay({ ...d, ...patch });
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);
  return [display, update] as const;
}

/** Folded parents and groups, per viewer. Done starts folded: its count is enough. */
export function useFolded(name: string) {
  const key = `tasks.folded.${name}`;
  const [set, setSet] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(key) ?? '["g:done"]') as string[]);
    } catch {
      return new Set(['g:done']);
    }
  });
  const toggle = useCallback(
    (id: string) =>
      setSet((s) => {
        const next = new Set(s);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        try {
          localStorage.setItem(key, JSON.stringify([...next]));
        } catch {}
        return next;
      }),
    [key]
  );
  return [set, toggle] as const;
}

export type QueryState = { answer: Answer | null; error: string | null; loading: boolean };

/** The display's `task.query`, kept current. */
export function useIssueQuery(display: Display, project: string | null) {
  const tasks = useTasks();
  const [state, setState] = useState<QueryState>({ answer: null, error: null, loading: true });
  const seq = useRef(0);
  const params = JSON.stringify(queryParams(display, project));

  const run = useCallback(() => {
    const mine = ++seq.current;
    call('task.query', JSON.parse(params))
      .then((answer) => mine === seq.current && setState({ answer, error: null, loading: false }))
      .catch((e: unknown) => mine === seq.current && setState((s) => ({ ...s, error: String((e as Error)?.message ?? e), loading: false })));
  }, [params]);

  // A new display asks at once; task events (the store's list changing) ask
  // once a burst settles, and at least once a second while one goes on.
  useEffect(() => run(), [run]);
  const later = useDebounced(run, 150, 1000);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    later.schedule();
  }, [tasks, later]);

  /** Show a drop before the core confirms it. */
  const optimistic = useCallback((drop: Drop, patch: (t: Issue) => Issue) => {
    setState((s) => {
      if (!s.answer) return s;
      const moved = moveInResult(s.answer as never, drop) as unknown as Answer;
      const tasks = moved.tasks.map((t, i) => (i === drop.index ? patch(t) : t));
      return { ...s, answer: { ...moved, tasks } };
    });
  }, []);

  /** Show a property edit before the core confirms it. */
  const patch = useCallback((index: number, change: Change) => {
    setState((s) => {
      if (!s.answer) return s;
      const tasks = s.answer.tasks.map((t, i) => (i === index ? applyChange(t, change) : t));
      return { ...s, answer: { ...s.answer, tasks } };
    });
  }, []);

  return { ...state, refresh: run, optimistic, patch };
}

/** Write one change to a task. */
export function setTask(t: { project: string; id: string }, change: Change) {
  return call('task.set', { project: t.project, id: t.id, ...change });
}

/** The same change on many tasks of one project, all or none. */
export function setMany(project: string, ids: string[], change: Change) {
  return call('task.setMany', { project, ids, ...change });
}

/** A change applied to a task's fields, for the optimistic copy. */
export function applyChange<T extends { fields: Record<string, unknown> }>(t: T, c: Change): T {
  const fields = { ...t.fields, ...(c.fields ?? {}) };
  if (c.status !== undefined) fields.status = c.status;
  if (c.priority !== undefined) fields.priority = c.priority;
  if (c.assignee !== undefined) fields.assignee = c.assignee;
  return { ...t, fields };
}

export type { Task };
