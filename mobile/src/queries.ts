import { useEffect, useMemo, useRef } from 'react';

import { store } from './cache';
import type { Attention, NextTask, Project, Run } from './core';
import { ATTENTION_EVENTS } from './decisions';
import { byUpdated, type DocRow } from './docs';
import { useLive, useStored, useStoreKey } from './live';
import { byStanding, milestonesOf, type MilestoneRow } from './milestones';
import { useRemote } from './remote';
import type { CoreClient } from './rpc';
import { applyRunEvent } from './runs';
import {
  missingTitles,
  type TitledRun,
  type Titles,
  titleFromTask,
  titleKey,
  withTitles,
} from './titles';

// The queries more than one screen reads, each in the shared store once:
// the runs (Runs, Review and a run's own screen), what waits on you (the
// tab badge and Needs you), the projects and the tasks ready to start.

/** Ready tasks a project offers; the phone starts the next few. */
export const READY_LIMIT = 6;

/** A task ready to start, with the project it is in. */
export type ReadyTask = NextTask & { project: string; projectName: string };

const loadRuns = (c: CoreClient) =>
  c.call('run.list', { all: true }).then((r) => r.runs);

/** Every run, kept current by the events that carry one. */
export function useRuns() {
  return useLive<Run[]>('runs', loadRuns, ['run.changed', 'run.started', 'run.security'], {
    apply: applyRunEvent,
  });
}

const loadProjects = (c: CoreClient) =>
  c.call('project.list', {}).then((r) => r.projects);

export function useProjects() {
  return useLive<Project[]>('projects', loadProjects, ['project.changed']);
}

const loadAttention = (c: CoreClient) => c.call('overseer.attention', {});

/** What waits on you: one read for the badge and the Needs you list. */
export function useAttention() {
  return useLive<Attention>('attention', loadAttention, ATTENTION_EVENTS);
}

/** The best next tasks of every project, best first. The projects come
 *  from the store when it has them, so the reads are one round, not two. */
export function useReady() {
  const projectsKey = useStoreKey('projects');
  const load = async (c: CoreClient): Promise<ReadyTask[]> => {
    const projects =
      store.get<Project[]>(projectsKey) ??
      (await store.load(projectsKey, () => loadProjects(c)));
    const lists = await Promise.all(
      projects.map((p) =>
        c
          .call('task.next', { project: p.id, limit: READY_LIMIT })
          .then((r) =>
            r.tasks.map((t) => ({ ...t, project: p.id, projectName: p.name }))
          )
          .catch(() => [] as ReadyTask[])
      )
    );
    return lists.flat().sort((a, b) => b.score - a.score);
  };
  return useLive<ReadyTask[]>('ready', load, [
    'task.created',
    'task.changed',
    'run.started',
  ]);
}

/** Calls at once while reading titles a list has never shown. */
const TITLE_READS = 8;

/**
 * The titles of the tasks `refs` name, by `titleKey`. Titles come from the
 * store; the ones never seen are read with `task.get`, a few at a time.
 */
export function useTaskTitles(
  refs: readonly { project: string; task: string }[] | undefined
): Titles | undefined {
  const { client, status } = useRemote();
  const key = useStoreKey('titles');
  const titles = useStored<Titles>('titles');
  const asking = useRef(new Set<string>());

  const ready = status.kind === 'ready';
  useEffect(() => {
    if (!ready || client === null || refs === undefined) return;
    const wanted = missingTitles(refs, titles).filter(
      (m) => !asking.current.has(titleKey(m.project, m.task))
    );
    if (wanted.length === 0) return;
    for (const m of wanted) asking.current.add(titleKey(m.project, m.task));
    void (async () => {
      for (let i = 0; i < wanted.length; i += TITLE_READS) {
        const batch = wanted.slice(i, i + TITLE_READS);
        const read = await Promise.all(
          batch.map((m) =>
            client
              .call('task.get', { project: m.project, id: m.task })
              .then(
                (t) => [titleKey(m.project, m.task), titleFromTask(t)] as const
              )
              .catch(() => null)
          )
        );
        const found = read.filter((r) => r !== null);
        if (found.length > 0)
          store.set(key, {
            ...(store.get<Titles>(key) ?? {}),
            ...Object.fromEntries(found),
          });
      }
    })().finally(() => {
      for (const m of wanted)
        asking.current.delete(titleKey(m.project, m.task));
    });
  }, [ready, client, refs, titles, key]);

  return titles;
}

/** `runs` with their task titles and project names; "Untitled task" until a
 *  title lands. */
export function useTitled(runs: readonly Run[] | undefined): TitledRun[] {
  const titles = useTaskTitles(runs);
  const projects = useProjects().data;
  return useMemo(
    () => withTitles(runs ?? [], titles, projects),
    [runs, titles, projects]
  );
}

/** The projects from the store when it has them, else read once: a list
 *  across projects then reads in one round, not two. */
async function projectsFor(c: CoreClient, key: string): Promise<Project[]> {
  return (
    store.get<Project[]>(key) ?? (await store.load(key, () => loadProjects(c)))
  );
}

/** Every project's milestones, what needs a look first. A project the
 *  phone cannot read is left out, not an error. */
export function useMilestones() {
  const projectsKey = useStoreKey('projects');
  const load = async (c: CoreClient): Promise<MilestoneRow[]> => {
    const projects = await projectsFor(c, projectsKey);
    const lists = await Promise.all(
      projects.map((p) =>
        c
          .call('planning.progress', { project: p.id })
          .then((r) => milestonesOf(r.containers, p))
          .catch(() => [] as MilestoneRow[])
      )
    );
    return lists.flat().sort(byStanding);
  };
  return useLive<MilestoneRow[]>('milestones', load, [
    'task.created',
    'task.changed',
  ]);
}

/** Every project's docs, archived ones left out, the newest first. */
export function useDocs() {
  const projectsKey = useStoreKey('projects');
  const load = async (c: CoreClient): Promise<DocRow[]> => {
    const projects = await projectsFor(c, projectsKey);
    const lists = await Promise.all(
      projects.map((p) =>
        c
          .call('doc.list', { project: p.id })
          .then((r) => r.docs.map((d) => ({ ...d, projectName: p.name })))
          .catch(() => [] as DocRow[])
      )
    );
    return lists.flat().sort(byUpdated);
  };
  return useLive<DocRow[]>('docs', load, ['doc.changed']);
}
