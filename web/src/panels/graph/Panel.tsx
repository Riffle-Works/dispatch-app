// The Graph: Vadim's interactive dependency chart from the old desktop app
// (0.56), on the core's `planning.graph`. Initiatives (when there are any),
// Projects, Milestones and Issues levels: a card per container with its
// progress bar, health and the task waits to other cards counted on the lines,
// or every linked task at the Issues level. A double-click on a card, or the
// inspector's first button, goes a level down; the trail climbs back up.
// `show('graph', {project, scope: {kind, id}, level, task})` opens it anywhere.
import { ChevronRightIcon } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { Empty } from '@/components/Empty';
import { call, useCoreEvent, useOverseer, useProjects, useRuns, useTasks } from '@/core/store';
import { cn } from '@/lib/utils';
import { PanelHeader } from '@/shell/layout';
import { show, usePanelArgs } from '@/shell/nav';
import { useFrame } from '@/shell/frame';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';

import { Chart } from './Chart';
import {
  type CardLevel,
  cardMap,
  cardParent,
  chartContext,
  chartModel,
  CONTAINERS,
  type GraphData,
  type Level,
  narrowChart,
  NO_INITIATIVE,
  reshapesWhole,
  UNIT,
} from './model';
import { openTaskModal } from '@/shell/task-modal';
import { queuedTasks } from '@/views/issue/milestone-dispatch';
import { MilestoneDispatch, useMilestoneProgress } from '@/views/issue/MilestoneDispatch';

type ScopeKind = 'workspace' | CardLevel;
type Scope = { kind: ScopeKind; id: string | null };
type Args = { project?: string; scope?: Scope; level?: Level; task?: string };

const LEVEL_LABEL: Record<Level, string> = {
  initiative: 'Initiatives',
  project: 'Projects',
  milestone: 'Milestones',
  issue: 'Tasks',
};
/** The level a scope opens on. */
const DEFAULT_LEVEL: Record<ScopeKind, Level> = {
  workspace: 'milestone',
  initiative: 'project',
  project: 'milestone',
  milestone: 'issue',
};
const BELOW: Record<CardLevel, Level> = { initiative: 'project', project: 'milestone', milestone: 'issue' };
const WHOLE: Scope = { kind: 'workspace', id: null };
// Events that change the board's shape; runs and asks come from the store live.
const REFRESH_ON = ['task.', 'planning.', 'project.'];

function stored<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(`graph.${key}`);
    return v === null ? fallback : (JSON.parse(v) as T);
  } catch {
    return fallback;
  }
}
function store(key: string, value: unknown) {
  try {
    localStorage.setItem(`graph.${key}`, JSON.stringify(value));
  } catch {
    // Kept for this session only.
  }
}

/** The levels a scope offers, top down; Initiatives only when the board has any. */
function levelsOf(scope: Scope, hasInitiatives: boolean): Level[] {
  const all: Level[] = hasInitiatives ? ['initiative', 'project', 'milestone', 'issue'] : ['project', 'milestone', 'issue'];
  const first = scope.kind === 'workspace' ? all[0] : BELOW[scope.kind];
  return all.slice(Math.max(0, all.indexOf(first)));
}

/** Opens a task or container in the task modal. */
function openTask(project: string, id: string) {
  openTaskModal(project, id);
}

/** Reads a scope's graph (and the whole board's, for names and parents), again whenever the
 * board changes; keeps the last answer while the next one comes. The whole board's is read
 * again only after an event that can change it (`reshapesWhole`). */
function useGraph(project: string | null, root: string | null) {
  const [data, setData] = useState<{ key: string; scoped: GraphData; whole: GraphData } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The last whole-board read, and how many reshaping events had come by when it was asked.
  const whole = useRef<{ project: string; graph: GraphData; at: number } | null>(null);
  const reshaped = useRef(0);
  useCoreEvent(REFRESH_ON, (e) => {
    if (reshapesWhole(e)) reshaped.current += 1;
    // Bursts (an agent filing ten tasks) read once.
    if (timer.current !== null) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      setTick((n) => n + 1);
    }, 250);
  });
  useEffect(() => () => void (timer.current !== null && clearTimeout(timer.current)), []);
  const key = `${project}|${root}`;
  useEffect(() => {
    if (project === null) return;
    let live = true;
    const w = whole.current;
    const at = reshaped.current;
    const kept = w !== null && w.project === project && w.at === at ? w.graph : null;
    Promise.all([
      call('planning.graph', root === null ? { project } : { project, root }),
      root === null || kept !== null ? null : call('planning.graph', { project }),
    ]).then(
      ([scoped, read]) => {
        const all = root === null ? scoped : (read ?? kept ?? scoped);
        if (all !== kept) whole.current = { project, graph: all, at };
        if (!live) return;
        setData({ key, scoped, whole: all });
        setError(null);
      },
      (e: unknown) => live && setError(`The graph could not be read: ${e instanceof Error ? e.message : String(e)}`)
    );
    return () => {
      live = false;
    };
  }, [project, root, key, tick]);
  return { data, error };
}

export default function Graph() {
  const frame = useFrame();
  const projects = useProjects();
  const tasks = useTasks();
  const runs = useRuns();
  const overseer = useOverseer();
  const args = usePanelArgs<Args>('graph');

  const [projectId, setProjectId] = useState<string | null>(() => args.project ?? stored('project', null));
  const [scope, setScope] = useState<Scope>(() => args.scope ?? stored('scope', WHOLE));
  const [level, setLevel] = useState<Level>(() => args.level ?? stored('level', 'milestone'));
  const [arrival, setArrival] = useState<string | null>(args.task ?? null);
  useEffect(() => {
    if (args.project !== undefined) setProjectId(args.project);
    if (args.scope !== undefined) setScope(args.scope);
    if (args.level !== undefined) setLevel(args.level);
    if (args.task !== undefined) {
      setArrival(args.task);
      if (args.level === undefined) setLevel('issue');
    }
  }, [args]);

  const project = projects.find((p) => p.id === projectId || p.name === projectId) ?? projects[0];
  const pid = project?.id ?? null;
  const root = scope.kind !== 'workspace' && scope.id !== NO_INITIATIVE ? scope.id : null;
  const { data, error } = useGraph(pid, root);

  const go = useCallback((next: Scope, nextLevel: Level) => {
    setScope(next);
    setLevel(nextLevel);
    store('scope', next);
    store('level', nextLevel);
  }, []);
  const pickProject = (id: string) => {
    setProjectId(id);
    store('project', id);
    go(WHOLE, DEFAULT_LEVEL.workspace);
  };
  const pickLevel = (next: Level) => {
    setLevel(next);
    store('level', next);
  };

  const fresh = data;
  // Every milestone in the scope (and the scope itself, when it is one): their dispatches.
  const milestoneIds = useMemo(() => {
    const ids = new Set((fresh?.scoped.nodes ?? []).filter((n) => n.kind === 'milestone').map((n) => n.id));
    if (scope.kind === 'milestone' && scope.id !== null) ids.add(scope.id);
    return [...ids];
  }, [fresh, scope]);
  const { progress, reload } = useMilestoneProgress(pid, milestoneIds);
  const queued = useMemo(() => queuedTasks(progress.values()), [progress]);
  const ctx = useMemo(
    () => chartContext(pid ?? '', overseer.items, runs, tasks, queued),
    [pid, overseer.items, runs, tasks, queued]
  );
  const renderDispatch = useCallback(
    (milestone: string) =>
      pid === null || !progress.has(milestone) ? null : (
        <MilestoneDispatch project={pid} milestone={milestone} progress={progress.get(milestone)} onChanged={reload} />
      ),
    [pid, progress, reload]
  );
  const chart = useMemo(() => {
    if (fresh === null) return null;
    const c = chartModel(fresh.scoped, ctx, fresh.whole);
    return scope.id === NO_INITIATIVE ? narrowChart(c, (t) => t.home.initiative === NO_INITIATIVE) : c;
  }, [fresh, ctx, scope.id]);
  const hasInitiatives = useMemo(() => (fresh?.whole.nodes ?? []).some((n) => n.kind === 'initiative'), [fresh]);
  const levels = levelsOf(scope, hasInitiatives);
  const shownLevel: Level = levels.includes(level) ? level : (levels.includes(DEFAULT_LEVEL[scope.kind]) ? DEFAULT_LEVEL[scope.kind] : levels[0]);
  const cards = useMemo(
    () => (chart === null || shownLevel === 'issue' ? null : cardMap(chart, shownLevel, ctx)),
    [chart, shownLevel, ctx]
  );

  // Containers' due dates from the store (`planning.graph` has none).
  const dueOf = useMemo(() => {
    const due = new Map<string, string>();
    for (const t of tasks) {
      const d = t.fields.dueDate;
      if (t.project === pid && typeof d === 'string' && d !== '') due.set(t.id, d);
    }
    return (id: string) => due.get(id) ?? null;
  }, [tasks, pid]);
  const parentOf = useCallback(
    (id: string) => (chart === null || shownLevel === 'issue' ? null : cardParent(chart, shownLevel, id)),
    [chart, shownLevel]
  );

  // The trail: the whole board, then each container down to the scope.
  const trail = useMemo(() => {
    if (scope.kind === 'workspace' || fresh === null) return [];
    const byId = new Map(fresh.whole.nodes.map((n) => [n.id, n]));
    const parentOfId = new Map(fresh.whole.edges.filter((e) => e.kind === 'parent').map((e) => [e.to, e.from]));
    const chain: { id: string; kind: CardLevel; label: string }[] = [];
    const seen = new Set<string>();
    for (let at: string | undefined = scope.id ?? undefined; at !== undefined; at = parentOfId.get(at)) {
      if (seen.has(at)) break;
      seen.add(at);
      const kind = at === NO_INITIATIVE ? 'initiative' : byId.get(at)?.kind;
      if (!(CONTAINERS as readonly string[]).includes(kind ?? '')) continue;
      if (kind === 'initiative' && !hasInitiatives) continue;
      chain.unshift({ id: at, kind: kind as CardLevel, label: at === NO_INITIATIVE ? 'No initiative' : (byId.get(at)?.title ?? at) });
    }
    return chain;
  }, [scope, fresh, hasInitiatives]);

  const onDrill = useCallback(
    (id: string) => {
      if (shownLevel === 'issue') return;
      const kind: CardLevel = id === NO_INITIATIVE ? 'initiative' : shownLevel;
      go({ kind, id }, BELOW[kind]);
    },
    [shownLevel, go]
  );

  const crumb = (label: string, on: boolean, onClick: () => void, key: string) => (
    <button
      key={key}
      type="button"
      onClick={onClick}
      className={cn(
        'hover:bg-surface-control h-6 max-w-40 truncate rounded-[6px] px-1.5 text-[12.5px] outline-none',
        on ? 'font-medium text-(--text-primary)' : 'text-muted-foreground'
      )}
    >
      {label}
    </button>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PanelHeader inset={frame.sidebarHidden} title={projects.length === 0 ? 'Graph' : undefined}>
        {projects.length > 0 && (
          <>
            <Select value={pid ?? ''} onValueChange={(v) => v && pickProject(v)}>
              <SelectTrigger size="sm" aria-label="Project" className="font-medium">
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
            {trail.length > 0 && (
              <nav aria-label="Scope" className="flex min-w-0 items-center gap-0.5">
                {crumb('Whole board', false, () => go(WHOLE, DEFAULT_LEVEL.workspace), 'whole')}
                {trail.map((c) => (
                  <span key={c.id} className="flex min-w-0 items-center gap-0.5">
                    <ChevronRightIcon aria-hidden className="text-muted-foreground size-3 shrink-0" />
                    {crumb(c.label, c.id === scope.id, () => go({ kind: c.kind, id: c.id }, DEFAULT_LEVEL[c.kind]), c.id)}
                  </span>
                ))}
              </nav>
            )}
            <div data-tauri-drag-region className="h-full flex-1" />
            {fresh !== null && (
              <ToggleGroup
                value={[shownLevel]}
                onValueChange={(v) => v[0] && pickLevel(v[0] as Level)}
                aria-label="Level"
                size="sm"
              >
                {levels.map((l) => (
                  <ToggleGroupItem key={l} value={l} data-bench={`level-${l}`} className="px-2.5 text-[12px]">
                    {LEVEL_LABEL[l]}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            )}
          </>
        )}
      </PanelHeader>
      {projects.length === 0 ? (
        <Empty className="m-auto">No projects.</Empty>
      ) : chart === null ? (
        error !== null ? <Empty className="m-auto">{error}</Empty> : null
      ) : (
        <Chart
          // A new project, scope or level starts from its own remembered state.
          key={`${pid}|${scope.id}|${shownLevel}`}
          chart={chart}
          cards={cards}
          level={shownLevel}
          unit={shownLevel === 'issue' ? null : UNIT[shownLevel]}
          prefsKey={`graph.prefs.${pid}`}
          dueOf={dueOf}
          cardParent={parentOf}
          parentWord={shownLevel === 'milestone' ? 'project' : shownLevel === 'project' && hasInitiatives ? 'initiative' : null}
          arrivalTaskId={arrival}
          onOpenTask={(id) => pid !== null && openTask(pid, id)}
          onOpenCard={(id) => pid !== null && openTask(pid, id)}
          onDrill={onDrill}
          onLevel={pickLevel}
          renderDispatch={renderDispatch}
        />
      )}
    </div>
  );
}
