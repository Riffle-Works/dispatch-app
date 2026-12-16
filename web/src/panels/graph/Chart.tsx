// The Graph's dependency chart (Vadim's MilestoneMapView, ported nearly as is):
// on a card level, containers as cards with the task waits between them as
// counted lines; on Issues, every linked task, laid out left to right by elkjs
// with routed lines. Both pan and zoom; a click traces what a node waits on
// (amber) and what it unblocks (teal), with an inspector that lists both.
// Find, highlight presets, Display and Copy as Mermaid sit in the toolbar.
import { PanelRightIcon, SearchIcon, SlidersHorizontalIcon } from 'lucide-react';
import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { Empty } from '@/components/Empty';
import { StatusGlyph } from '@/components/task-glyphs';
import { cn } from '@/lib/utils';
import { Button } from '@/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/ui/command';
import { IconButton } from '@/ui/ai/icon-button';
import { PillButton } from '@/ui/ai/pill';
import { Switch } from '@/ui/ai/switch';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover';

import s from './chart.module.css';
import { type CanvasEdge, ChartCanvas, type EdgeTone, LegendItem, NO_MILESTONE_GROUP, type NodeTrace, PillSwatch, TraceSwatch } from './ChartCanvas';
import { CardInspector, InspectorOverview, LinkInspector, SetInspector, TaskInspector } from './ChartInspector';
import { CARD_NODE, CardChartNode, StateSwatch, TASK_NODE, TaskChartNode } from './ChartNodes';
import { type ChartLayout, type ChartSpec, layoutChart } from './chartLayout';
import { type Box, unionBox } from './chartViewport';
import { milestonesToMermaid, tasksToMermaid } from './mermaidExport';
import {
  type CardMap,
  type ChartModel,
  type ChartState,
  type ChartTask,
  type ChartUnit,
  type ContainerStatus,
  drawnTasks,
  type Level,
  traceChart,
} from './model';
import { capital, CHART_STATE, STATE_ORDER } from './tones';
import { type ChartViewportApi, useChartViewport } from './useChartViewport';

/** More task cards than this is too many for one readable chart (or one quick layout). */
export const TASK_DRAW_CAP = 400;

/** The chart's display choices, remembered per project. */
export interface ChartPrefs {
  hideLanded: boolean;
  showUnlinked: boolean;
  /** Box each card in its parent (a task in its milestone, a milestone in its project). */
  grouped: boolean;
  inspector: boolean;
}

const DEFAULT_PREFS: ChartPrefs = { hideLanded: false, showUnlinked: false, grouped: false, inspector: true };

// Each flag on its own, so a stored object from an older shape keeps what still fits.
function storedPrefs(key: string): ChartPrefs {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return DEFAULT_PREFS;
    const flag = (name: keyof ChartPrefs) => {
      const value: unknown = Reflect.get(raw, name);
      return typeof value === 'boolean' ? value : DEFAULT_PREFS[name];
    };
    return {
      hideLanded: flag('hideLanded'),
      showUnlinked: flag('showUnlinked'),
      grouped: flag('grouped'),
      inspector: flag('inspector'),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function storePrefs(key: string, prefs: ChartPrefs) {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    // Kept for this session only.
  }
}

/** What the chart has selected. Presets are stored by id, so they follow the live data. */
type Selection =
  | { kind: 'task'; id: string }
  | { kind: 'card'; id: string }
  | { kind: 'link'; from: string; to: string }
  | { kind: 'preset'; id: string };

interface HighlightSet {
  label: string;
  blurb: string;
  ids: readonly string[];
}

interface Preset {
  id: string;
  label: string;
  blurb: string;
  ids: (chart: ChartModel) => readonly string[];
}

// The highlight chips: the reference map's three, plus what needs you.
const PRESETS: readonly Preset[] = [
  {
    id: 'chain',
    label: 'Longest chain',
    blurb:
      'The longest run of open tasks where each waits on the one before. Nothing at its end can land until every step before it does.',
    ids: (chart) => chart.longestChain,
  },
  {
    id: 'ready',
    label: 'Ready',
    blurb: 'Open tasks whose blockers have all landed, or that have none.',
    ids: (chart) => chart.readyNow,
  },
  {
    id: 'moving',
    label: 'In progress',
    blurb: 'Tasks working, in review or landing.',
    ids: (chart) => chart.inProgress,
  },
  {
    id: 'needs-you',
    label: 'Needs you',
    blurb: 'Tasks with an ask waiting on you, or whose last run failed.',
    ids: (chart) => chart.needsYou,
  },
];

const ZOOM_STEP = 1.35;
// Below this stage width a whole Issues chart is too small to read, so the first fit frames
// the head of the longest chain instead.
const NARROW_STAGE_PX = 600;
const COPIED_MS = 1500;

const pairKey = (from: string, to: string) => `${from}\u0000${to}`;
const groupIdOf = (task: ChartTask) => (task.home.milestone === null ? NO_MILESTONE_GROUP : `group:${task.home.milestone}`);

/** The world box around some placed nodes, with room to breathe, or null if none are placed. */
function boxOf(layout: ChartLayout, ids: Iterable<string>): Box | null {
  const boxes: Box[] = [];
  for (const id of ids) {
    const box = layout.nodes.get(id);
    if (box !== undefined) boxes.push(box);
  }
  const union = unionBox(boxes);
  if (union === null) return null;
  return { x: union.x - 20, y: union.y - 20, width: union.width + 40, height: union.height + 40 };
}

function cssEscape(id: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(id) : id.replace(/["\\]/g, '\\$&');
}

const wholeBox = (layout: ChartLayout): Box => ({ x: 0, y: 0, width: layout.width, height: layout.height });

/** Whether a world box shows entirely on the stage under the viewport's transform. */
function onStage(viewport: ChartViewportApi, box: Box): boolean {
  const { x, y, k } = viewport.transform();
  const { width, height } = viewport.size();
  const left = box.x * k + x;
  const top = box.y * k + y;
  return left >= 0 && top >= 0 && left + box.width * k <= width && top + box.height * k <= height;
}

/** Per-node and per-edge emphasis for the current selection; null fields mean "at rest". */
interface Highlight {
  node: (id: string) => NodeTrace | null;
  edge: (from: string, to: string) => EdgeTone | null;
}

const AT_REST: Highlight = { node: () => null, edge: () => null };

/**
 * What lights up for a selection. A task lights everything upstream amber and downstream
 * teal, an edge counting as traced only when both its ends are; a card lights its direct
 * neighbours the same way; a link or a set lights its members; everything else fades.
 */
function highlightFor(
  selection: Selection | null,
  set: HighlightSet | null,
  level: Level,
  chart: ChartModel,
  cardEdges: readonly { from: string; to: string }[]
): Highlight {
  if (selection === null) return AT_REST;
  if (selection.kind === 'task') {
    const sel = selection.id;
    const up = traceChart(chart, sel, 'up');
    const down = traceChart(chart, sel, 'down');
    return {
      node: (id) => (id === sel ? 'sel' : up.has(id) ? 'up' : down.has(id) ? 'down' : 'dim'),
      edge: (from, to) =>
        up.has(from) && (to === sel || up.has(to))
          ? 'up'
          : down.has(to) && (from === sel || down.has(from))
            ? 'down'
            : 'dim',
    };
  }
  if (selection.kind === 'card') {
    const sel = selection.id;
    const ins = new Set(cardEdges.filter((e) => e.to === sel).map((e) => e.from));
    const outs = new Set(cardEdges.filter((e) => e.from === sel).map((e) => e.to));
    return {
      node: (id) => (id === sel ? 'sel' : ins.has(id) ? 'up' : outs.has(id) ? 'down' : 'dim'),
      edge: (from, to) => (to === sel ? 'up' : from === sel ? 'down' : 'dim'),
    };
  }
  if (selection.kind === 'link') {
    const { from: a, to: b } = selection;
    return {
      node: (id) => (id === a ? 'up' : id === b ? 'down' : 'dim'),
      edge: (from, to) => (from === a && to === b ? 'set' : 'dim'),
    };
  }
  if (set === null || set.ids.length === 0) return AT_REST;
  const members =
    level === 'issue'
      ? new Set(set.ids)
      : new Set(
          set.ids.map((id) => chart.tasks.get(id)?.home[level]).filter((m): m is string => m !== null && m !== undefined)
        );
  return {
    node: (id) => (members.has(id) ? 'set' : 'dim'),
    edge: (from, to) => (level === 'issue' && members.has(from) && members.has(to) ? 'set' : 'dim'),
  };
}

/** The legend under the Issues chart: the states actually drawn, then the trace lines. */
function TasksLegend({ chart, drawn }: { chart: ChartModel; drawn: readonly string[] }) {
  const present = new Set<ChartState>();
  for (const id of drawn) {
    const state = chart.tasks.get(id)?.state;
    if (state !== undefined) present.add(state);
  }
  // Blocked and draft cards look alike, so the legend lists them as one entry.
  const both = present.has('blocked') && present.has('draft');
  return (
    <>
      {STATE_ORDER.filter((state) => present.has(state) && !(both && state === 'draft')).map((state) => (
        <LegendItem key={state} swatch={<StateSwatch state={state} />}>
          {state === 'blocked' && both ? 'Blocked or draft' : CHART_STATE[state]}
        </LegendItem>
      ))}
      <TraceLegend />
    </>
  );
}

function TraceLegend() {
  return (
    <>
      <LegendItem swatch={<TraceSwatch dir="up" />}>Waits on</LegendItem>
      <LegendItem swatch={<TraceSwatch dir="down" />}>Unblocks</LegendItem>
    </>
  );
}

function CardsLegend({ attention, unit }: { attention: boolean; unit: ChartUnit }) {
  return (
    <>
      <TraceLegend />
      <LegendItem swatch={<PillSwatch />}>Task waits</LegendItem>
      {attention && <LegendItem swatch={<PillSwatch attention />}>From {unit.one === 'initiative' ? 'an' : 'a'} {unit.one} that needs attention</LegendItem>}
    </>
  );
}

const EMPTY_STATUS: ContainerStatus = { asks: 0, failed: 0, working: 0, review: 0, done: 0, total: 0, health: 'idle' };
const EMPTY_MIX = { mix: { landed: 0, landing: 0, review: 0, working: 0, needYou: 0, failed: 0, ready: 0, waiting: 0 }, open: [], next: null };

export interface ChartProps {
  chart: ChartModel;
  /** The card level's cards, or null on Issues. */
  cards: CardMap | null;
  level: Level;
  unit: ChartUnit | null;
  /** Keys the remembered display choices; the host keys the component by scope too. */
  prefsKey: string;
  /** A container's due date, if it has one. */
  dueOf: (id: string) => string | null;
  /** The frame a card sits in for "Box by …" (a milestone's project). */
  cardParent: (id: string) => { id: string; label: string } | null;
  /** The frame's name in that switch ("project"), or null when cards have none. */
  parentWord: string | null;
  /** A task to select and frame on arrival. */
  arrivalTaskId?: string | null;
  onOpenTask: (id: string) => void;
  /** Opens a card's own page; null for "No initiative", which has none. */
  onOpenCard: (id: string) => void;
  /** A card's way down a level: a double-click, and the inspector's primary button. */
  onDrill: (id: string) => void;
  /** The Issues level offered from the too-large state. */
  onLevel: (level: Level) => void;
  /** A milestone's Dispatch: under each milestone card, and in each milestone's box on Issues. */
  renderDispatch?: (milestone: string) => ReactNode;
}

export function Chart({
  chart,
  cards,
  level,
  unit,
  prefsKey,
  dueOf,
  cardParent,
  parentWord,
  arrivalTaskId = null,
  onOpenTask,
  onOpenCard,
  onDrill,
  onLevel,
  renderDispatch,
}: ChartProps) {
  // Milestone cards keep a row for their Dispatch; milestone boxes a band.
  const dispatchCards = renderDispatch !== undefined && level === 'milestone';
  const dispatchBoxes = renderDispatch !== undefined;
  const [prefs, setPrefs] = useState<ChartPrefs>(() => storedPrefs(prefsKey));
  const [copied, setCopied] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const viewport = useChartViewport();
  const isCards = cards !== null;

  const edgeOf = useMemo(() => new Map((cards?.edges ?? []).map((e) => [pairKey(e.from, e.to), e])), [cards]);
  const drawn = useMemo(
    () => (isCards ? [] : drawnTasks(chart, { hideLanded: prefs.hideLanded, showUnlinked: prefs.showUnlinked })),
    [chart, isCards, prefs.hideLanded, prefs.showUnlinked]
  );
  const drawnSet = useMemo(() => new Set(drawn), [drawn]);
  // Everything the Issues chart can draw with every toggle open: what search lists and what a
  // pick can trace. A landed task with no links is in neither.
  const findable = useMemo(() => drawnTasks(chart, { hideLanded: false, showUnlinked: true }), [chart]);
  const findableSet = useMemo(() => new Set(findable), [findable]);
  const unlinkedOpen = useMemo(() => new Set(chart.unlinkedOpen), [chart]);

  /** A card's tasks for its inspector: open work most urgent first, then landed. */
  const cardTaskIds = useCallback(
    (id: string): string[] => {
      const open = cards?.mixes.get(id)?.open ?? [];
      const openSet = new Set(open);
      const rest = (cards?.childrenOf.get(id) ?? []).filter((t) => !openSet.has(t));
      return [...open, ...rest];
    },
    [cards]
  );

  const resolveSet = useCallback(
    (sel: Selection | null): HighlightSet | null => {
      if (sel?.kind !== 'preset') return null;
      const preset = PRESETS.find((p) => p.id === sel.id);
      if (preset === undefined) return null;
      return { label: preset.label, blurb: preset.blurb, ids: preset.ids(chart).filter((id) => findableSet.has(id)) };
    },
    [chart, findableSet]
  );

  // The selection as it stands against the current data: a task that was dropped or is hidden
  // by a toggle, a card or a link that no longer exists reads as no selection.
  const active: Selection | null = (() => {
    if (selection === null) return null;
    switch (selection.kind) {
      case 'task':
        return !isCards && drawnSet.has(selection.id) ? selection : null;
      case 'card':
        return cards?.titleOf.has(selection.id) ? selection : null;
      case 'link':
        return edgeOf.has(pairKey(selection.from, selection.to)) ? selection : null;
      default:
        return resolveSet(selection) === null ? null : selection;
    }
  })();
  const activeSet = useMemo(() => resolveSet(active), [resolveSet, active]);
  useEffect(() => {
    if (selection !== null && active === null) setSelection(null);
  }, [selection, active]);

  // The spec is rebuilt from JSON so its identity changes only when its content does: a data
  // update that moves nothing on the chart neither re-runs the layout nor re-renders it.
  const tooLarge = !isCards && drawn.length > TASK_DRAW_CAP;
  const specJson = useMemo((): string => {
    if (cards !== null) {
      if (cards.ids.length === 0) return '';
      const frames = new Map<string, string>();
      const nodes = cards.ids.map((id) => {
        const parent = prefs.grouped ? cardParent(id) : null;
        if (parent !== null) frames.set(parent.id, parent.label);
        return {
          id,
          width: CARD_NODE.width,
          height: CARD_NODE.height + (dispatchCards ? CARD_NODE.dispatch : 0),
          group: parent === null ? null : `parent:${parent.id}`,
        };
      });
      const spec: ChartSpec = {
        nodes,
        edges: cards.edges.map((e) => ({ id: pairKey(e.from, e.to), from: e.from, to: e.to })),
        groups: [...frames].map(([id, label]) => ({ id: `parent:${id}`, label, parent: null })),
      };
      return JSON.stringify(spec);
    }
    if (drawn.length === 0 || tooLarge) return '';
    const height = TASK_NODE.height + (prefs.grouped ? 0 : TASK_NODE.kicker);
    // Model order (the core's), which a task landing does not move, so the layout cache holds.
    const tasks = drawn.map((id) => chart.tasks.get(id)).filter((t): t is ChartTask => t !== undefined);
    const boxes = new Map<string, string>();
    if (prefs.grouped) for (const t of tasks) if (!boxes.has(groupIdOf(t))) boxes.set(groupIdOf(t), t.milestoneTitle);
    const spec: ChartSpec = {
      nodes: tasks.map((t) => ({ id: t.id, width: TASK_NODE.width, height, group: prefs.grouped ? groupIdOf(t) : null })),
      edges: chart.edges
        .filter(([a, b]) => drawnSet.has(a) && drawnSet.has(b))
        .map(([a, b]) => ({ id: pairKey(a, b), from: a, to: b })),
      groups: [...boxes].map(([id, label]) => ({ id, label, controls: dispatchBoxes && id !== NO_MILESTONE_GROUP })),
    };
    return JSON.stringify(spec);
  }, [cards, chart, drawn, drawnSet, prefs.grouped, tooLarge, cardParent, dispatchCards, dispatchBoxes]);
  const spec = useMemo((): ChartSpec | null => (specJson === '' ? null : (JSON.parse(specJson) as ChartSpec)), [specJson]);

  // The laid-out chart, tagged with the spec and level it answers so a stale layout of another
  // level is never drawn; a stale layout of this level stays up while the next computes.
  const [placed, setPlaced] = useState<{ spec: ChartSpec; level: Level; layout: ChartLayout } | null>(null);
  const [layoutError, setLayoutError] = useState<string | null>(null);
  useEffect(() => {
    if (spec === null) return;
    let live = true;
    setLayoutError(null);
    layoutChart(spec).then(
      (result) => {
        if (live) setPlaced({ spec, level, layout: result });
      },
      (error: unknown) => {
        if (!live) return;
        setLayoutError(`The chart could not be laid out: ${error instanceof Error ? error.message : 'unknown error'}`);
      }
    );
    return () => {
      live = false;
    };
  }, [spec, level]);
  const shown = placed !== null && placed.level === level && spec !== null ? placed.layout : null;
  const current = placed !== null && placed.spec === spec ? placed.layout : null;

  const anchorId = active?.kind === 'task' || active?.kind === 'card' ? active.id : null;
  const framedIds = useMemo((): string[] => {
    if (active === null) return [];
    if (active.kind === 'task' || active.kind === 'card') return [active.id];
    if (active.kind === 'link') return [active.from, active.to];
    const set = activeSet?.ids ?? [];
    return level === 'issue'
      ? [...set]
      : set.map((id) => chart.tasks.get(id)?.home[level]).filter((m): m is string => m !== null && m !== undefined);
  }, [active, activeSet, level, chart]);

  // A pending "zoom to these" for the next layout; what the chart was last framed for (the
  // level and the toggles that reshape it), so only those changes fit the whole chart again;
  // and the layout last placed, so new data keeps the selected node where it was on screen.
  const focusRef = useRef<{ ids: ReadonlySet<string>; maxScale: number } | null>(null);
  const framingKey = `${level}|${prefs.hideLanded}|${prefs.showUnlinked}|${prefs.grouped}`;
  const framedRef = useRef<string | null>(null);
  const lastLayoutRef = useRef<ChartLayout | null>(null);
  // A layout effect, so a new layout never paints a frame at the previous framing.
  useLayoutEffect(() => {
    if (placed === null || placed.spec !== spec) return;
    const next = placed.layout;
    const previous = lastLayoutRef.current;
    if (previous === next) return;
    lastLayoutRef.current = next;
    const focus = focusRef.current;
    focusRef.current = null;
    const focusBox = focus === null ? null : boxOf(next, focus.ids);
    if (focusBox !== null && focus !== null) {
      framedRef.current = framingKey;
      viewport.fit(focusBox, { maxScale: focus.maxScale });
      return;
    }
    if (framedRef.current !== framingKey) {
      const first = framedRef.current === null;
      framedRef.current = framingKey;
      const head = chart.longestChain[0];
      const narrow = viewport.size().width > 0 && viewport.size().width < NARROW_STAGE_PX;
      const headBox = first && level === 'issue' && head !== undefined && narrow ? boxOf(next, [head]) : null;
      if (headBox !== null) viewport.fit(headBox, { maxScale: 0.6, animate: false });
      else viewport.fit(wholeBox(next), { animate: false });
      return;
    }
    // The same chart with new data. Keep the selected node where it was on screen; with
    // nothing selected, refit unless the user has moved the view, which is theirs to keep.
    const before = anchorId === null ? undefined : previous?.nodes.get(anchorId);
    const after = anchorId === null ? undefined : next.nodes.get(anchorId);
    if (before !== undefined && after !== undefined) {
      const { k } = viewport.transform();
      viewport.pan((before.x - after.x) * k, (before.y - after.y) * k);
    } else if (!viewport.moved()) {
      viewport.fit(wholeBox(next), { animate: false });
    }
  }, [placed, spec, viewport, framingKey, chart, level, anchorId]);

  const fitAll = useCallback(() => {
    if (current !== null) viewport.fit(wholeBox(current));
  }, [current, viewport]);

  // On a resize, an untouched chart refits; a selection that would end up partly off the
  // stage is framed again at no more than the current zoom; a moved view is left alone.
  const resizeRef = useRef(() => {});
  useEffect(() => {
    resizeRef.current = () => {
      if (current === null) return;
      if (framedIds.length > 0) {
        const box = boxOf(current, framedIds);
        if (box !== null && !onStage(viewport, box)) {
          viewport.fit(box, { maxScale: viewport.transform().k, animate: false });
        }
      } else if (!viewport.moved()) {
        viewport.fit(wholeBox(current), { animate: false });
      }
    };
  });
  useEffect(() => {
    viewport.onResize(() => resizeRef.current());
    return () => viewport.onResize(null);
  }, [viewport]);

  /** Zooms to `ids` now, or once the layout a pending toggle change starts has landed. */
  const focusOn = (ids: ReadonlySet<string>, maxScale: number, awaitsLayout: boolean) => {
    const box = !awaitsLayout && current !== null ? boxOf(current, ids) : null;
    if (box !== null) viewport.fit(box, { maxScale });
    else focusRef.current = { ids, maxScale };
  };

  const updatePrefs = (patch: Partial<ChartPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    storePrefs(prefsKey, next);
  };

  /** The toggle changes that put `ids` on the Issues chart: show unlinked, stop hiding landed. */
  const revealPatch = (ids: readonly string[]): Partial<ChartPrefs> => {
    const patch: Partial<ChartPrefs> = {};
    for (const id of ids) {
      const task = chart.tasks.get(id);
      if (task === undefined || !findableSet.has(id)) continue;
      if (prefs.hideLanded && task.state === 'landed') patch.hideLanded = false;
      if (!prefs.showUnlinked && chart.linked.size > 0 && unlinkedOpen.has(id)) patch.showUnlinked = true;
    }
    return patch;
  };

  // A pick made from the inspector moves focus to the picked node, so the keyboard keeps its
  // place and the chart's keys work.
  const asideRef = useRef<HTMLElement | null>(null);
  const [focusNode, setFocusNode] = useState<string | null>(null);
  const fromInspector = () => asideRef.current?.contains(document.activeElement) === true;

  /** Selects a task from anywhere (search, the inspector, a set), opening toggles as needed,
   * and zooms to it. On a card level, or for a task the chart never draws, it opens instead. */
  const goTo = (id: string) => {
    if (isCards || !findableSet.has(id)) {
      if (chart.tasks.has(id)) onOpenTask(id);
      return;
    }
    const patch = revealPatch([id]);
    const awaitsLayout = Object.keys(patch).length > 0;
    if (fromInspector()) setFocusNode(id);
    if (awaitsLayout) updatePrefs(patch);
    setSelection({ kind: 'task', id });
    focusOn(new Set([id]), 1, awaitsLayout);
  };

  // A link that named a task selects and frames it once on arrival.
  const goToRef = useRef(goTo);
  goToRef.current = goTo;
  const arrivedRef = useRef<string | null>(null);
  useEffect(() => {
    if (arrivalTaskId === null || arrivedRef.current === arrivalTaskId || isCards) return;
    arrivedRef.current = arrivalTaskId;
    goToRef.current(arrivalTaskId);
  }, [arrivalTaskId, isCards]);

  const selectCard = (id: string) => {
    if (fromInspector()) setFocusNode(id);
    setSelection({ kind: 'card', id });
  };

  useEffect(() => {
    if (focusNode === null || shown === null) return;
    const node = document.querySelector(`[data-chart-node="${cssEscape(focusNode)}"]`)?.querySelector<HTMLElement>('button');
    if (node === null || node === undefined) return;
    setFocusNode(null);
    node.focus({ preventScroll: true });
  }, [focusNode, shown]);

  const showPreset = (id: string) => {
    const sel: Selection = { kind: 'preset', id };
    const ids = resolveSet(sel)?.ids ?? [];
    const patch = isCards ? {} : revealPatch(ids);
    const awaitsLayout = Object.keys(patch).length > 0;
    if (awaitsLayout) updatePrefs(patch);
    setSelection(sel);
    const focus = isCards
      ? new Set(ids.map((t) => chart.tasks.get(t)?.home[level as 'milestone']).filter((m): m is string => !!m))
      : new Set(ids);
    focusOn(focus, 0.9, awaitsLayout);
  };

  const clear = () => setSelection(null);

  const copy = () => {
    let text: string;
    if (cards !== null) {
      text = milestonesToMermaid(
        cards.ids.map((id) => ({
          id,
          title: cards.titleOf.get(id) ?? id,
          done: cards.status.get(id)?.done ?? 0,
          total: cards.status.get(id)?.total ?? 0,
        })),
        cards.edges
      );
    } else {
      // Every drawn task in its milestone's subgraph, with every wait among them.
      const groups = new Map<string, { id: string; title: string; tasks: { id: string; key: string | null; title: string; blockedBy: string[] }[] }>();
      for (const id of drawn) {
        const t = chart.tasks.get(id);
        if (t === undefined) continue;
        const gid = t.home.milestone ?? 'no-milestone';
        let g = groups.get(gid);
        if (g === undefined) {
          g = { id: gid, title: t.milestoneTitle, tasks: [] };
          groups.set(gid, g);
        }
        g.tasks.push({ id, key: t.key, title: t.title, blockedBy: [...(chart.blockersOf.get(id) ?? [])] });
      }
      text = tasksToMermaid([...groups.values()]);
    }
    void navigator.clipboard.writeText(text).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), COPIED_MS);
      },
      () => {}
    );
  };

  // Chart keys, live while the canvas or a node has focus.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return;
    let handled = true;
    if (event.key === '/') setSearchOpen(true);
    else if (event.key === 'Escape' && active !== null) clear();
    else if (event.key === '0') fitAll();
    else if (event.key === '+' || event.key === '=') viewport.zoomBy(ZOOM_STEP);
    else if (event.key === '-') viewport.zoomBy(1 / ZOOM_STEP);
    else handled = false;
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  };

  const highlight = useMemo(
    () => highlightFor(active, activeSet, level, chart, cards?.edges ?? []),
    [active, activeSet, level, chart, cards]
  );

  const canvasEdges = useMemo((): CanvasEdge[] => {
    if (shown === null) return [];
    return shown.edges.map((edge) => {
      const traced = highlight.edge(edge.from, edge.to);
      if (cards === null) {
        return {
          id: edge.id,
          points: edge.points,
          labelAt: edge.labelAt,
          tone: traced ?? 'idle',
          dashed: chart.tasks.get(edge.from)?.state === 'landed',
        };
      }
      const count = edgeOf.get(pairKey(edge.from, edge.to))?.count ?? 0;
      const from = cards.titleOf.get(edge.from) ?? edge.from;
      const to = cards.titleOf.get(edge.to) ?? edge.to;
      // Heavier for more waits; a traced line is heavier still, so it reads as the strongest.
      const weight = 1.2 + Math.min(4, count * 0.55);
      return {
        id: edge.id,
        points: edge.points,
        labelAt: edge.labelAt,
        tone: traced ?? (cards.status.get(edge.from)?.health === 'attention' ? 'attention' : 'idle'),
        width: traced === null || traced === 'dim' ? weight : weight + 1.2,
        label: String(count),
        hint: `${to} waits on ${from} ${count} ${count === 1 ? 'time' : 'times'}`,
        onSelect: () => setSelection({ kind: 'link', from: edge.from, to: edge.to }),
      };
    });
  }, [shown, highlight, chart, cards, edgeOf]);
  const attentionEdges = (cards?.edges ?? []).some((e) => cards?.status.get(e.from)?.health === 'attention');

  // Stable handlers for the memoised cards; they read the latest props through a ref.
  const handlersRef = useRef({ onOpenTask, onDrill });
  useEffect(() => {
    handlersRef.current = { onOpenTask, onDrill };
  });
  const onSelectTask = useCallback((id: string) => setSelection({ kind: 'task', id }), []);
  const onSelectCard = useCallback((id: string) => setSelection({ kind: 'card', id }), []);
  const onOpenTaskNode = useCallback((id: string) => handlersRef.current.onOpenTask(id), []);
  const onDrillNode = useCallback((id: string) => handlersRef.current.onDrill(id), []);

  const renderNode = (id: string) => {
    if (cards === null) {
      const task = chart.tasks.get(id);
      if (task === undefined) return null;
      return (
        <TaskChartNode
          task={task}
          showMilestone={!prefs.grouped}
          selected={active?.kind === 'task' && active.id === id}
          onSelect={onSelectTask}
          onOpen={onOpenTaskNode}
        />
      );
    }
    const title = cards.titleOf.get(id);
    if (title === undefined) return null;
    const mix = cards.mixes.get(id) ?? EMPTY_MIX;
    const card = (
      <CardChartNode
        id={id}
        title={title}
        status={cards.status.get(id) ?? EMPTY_STATUS}
        mix={mix.mix}
        next={mix.next === null ? null : (chart.tasks.get(mix.next) ?? null)}
        openCount={mix.open.length}
        dueDate={dueOf(id)}
        selected={active?.kind === 'card' && active.id === id}
        onSelect={onSelectCard}
        onOpen={onDrillNode}
      />
    );
    if (!dispatchCards) return card;
    return (
      <>
        {card}
        <div data-chart-ignore="" className={s.cardFoot}>
          {renderDispatch?.(id)}
        </div>
      </>
    );
  };

  const unlinkedHidden = !isCards && !prefs.showUnlinked && chart.linked.size > 0 ? chart.unlinkedOpen.length : 0;

  const inspector = (() => {
    if (active?.kind === 'task') {
      return (
        <TaskInspector
          chart={chart}
          id={active.id}
          onPick={goTo}
          onFitChain={(ids) => focusOn(ids, 1, false)}
          onOpen={onOpenTask}
          onClear={clear}
        />
      );
    }
    if (active?.kind === 'card' && cards !== null && unit !== null) {
      const id = active.id;
      const named = (other: string) => ({ id: other, title: cards.titleOf.get(other) ?? other });
      return (
        <CardInspector
          chart={chart}
          pairs={cards.pairs}
          id={id}
          title={cards.titleOf.get(id) ?? id}
          status={cards.status.get(id) ?? EMPTY_STATUS}
          dueDate={dueOf(id)}
          waitsOn={cards.edges.filter((e) => e.to === id).map((e) => named(e.from))}
          unblocks={cards.edges.filter((e) => e.from === id).map((e) => named(e.to))}
          taskIds={cardTaskIds(id)}
          unit={unit}
          onPick={goTo}
          onPickCard={selectCard}
          onOpen={chart.byId.has(id) ? onOpenCard : null}
          onDrill={onDrill}
          onClear={clear}
        />
      );
    }
    if (active?.kind === 'link' && cards !== null && unit !== null) {
      return (
        <LinkInspector
          chart={chart}
          pairs={cards.pairs}
          from={{ id: active.from, title: cards.titleOf.get(active.from) ?? active.from }}
          to={{ id: active.to, title: cards.titleOf.get(active.to) ?? active.to }}
          unit={unit}
          onPick={goTo}
          onClear={clear}
        />
      );
    }
    if (activeSet !== null) {
      return (
        <SetInspector
          chart={chart}
          label={activeSet.label}
          blurb={activeSet.blurb}
          ids={activeSet.ids}
          onPick={goTo}
          onClear={clear}
        />
      );
    }
    return (
      <InspectorOverview
        chart={chart}
        cards={isCards}
        unit={unit}
        unlinkedHidden={unlinkedHidden}
        onPick={goTo}
        onShowUnlinked={() => updatePrefs({ showUnlinked: true })}
      />
    );
  })();

  // One line for screen readers when the selection changes; data updates stay quiet.
  const status = (() => {
    if (active?.kind === 'task') {
      const task = chart.tasks.get(active.id);
      const up = chart.blockersOf.get(active.id)?.length ?? 0;
      const down = chart.dependentsOf.get(active.id)?.length ?? 0;
      return task === undefined ? '' : `${task.key ? `${task.key} ` : ''}${task.title} selected: waits on ${up}, unblocks ${down}.`;
    }
    if (active?.kind === 'card') return `${cards?.titleOf.get(active.id) ?? active.id} selected.`;
    if (active?.kind === 'link') {
      return `${cards?.titleOf.get(active.to) ?? active.to} waits on ${cards?.titleOf.get(active.from) ?? active.from} selected.`;
    }
    if (activeSet !== null) return `${activeSet.label} highlighted, ${activeSet.ids.length} tasks.`;
    return '';
  })();

  const empty =
    cards !== null && cards.ids.length === 0 && unit !== null
      ? `No ${unit.many} here yet. Put tasks under ${unit.many} to see how they wait on each other.`
      : cards === null && chart.tasks.size === 0
        ? 'No tasks here yet. Tasks show up with the waits between them.'
        : null;
  const nothingDrawn = cards === null && empty === null && drawn.length === 0;

  let landed = 0;
  let total = 0;
  for (const task of chart.tasks.values()) {
    if (cards !== null && !task.home[level as 'milestone']) continue;
    total++;
    if (task.state === 'landed') landed++;
  }
  const waits = cards !== null ? cards.edges.reduce((sum, e) => sum + e.count, 0) : chart.edges.length;
  const summary =
    cards !== null && unit !== null
      ? `${cards.ids.length} ${cards.ids.length === 1 ? unit.one : unit.many} · ${waits === 0 ? 'no waits between them' : `${waits} ${waits === 1 ? 'wait' : 'waits'} between them`} · ${landed}/${total} landed`
      : `${chart.tasks.size} ${chart.tasks.size === 1 ? 'task' : 'tasks'} · ${waits} ${waits === 1 ? 'wait' : 'waits'} · ${landed}/${total} landed`;

  const onSearchPick = (value: string) => {
    setSearchOpen(false);
    const id = value.slice(2);
    if (value.startsWith('c:')) {
      selectCard(id);
      focusOn(new Set([id]), 1, false);
    } else {
      goTo(id);
    }
  };

  const boxWord = cards === null ? 'milestone' : parentWord;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-1.5 px-2">
        {empty === null && (
          <>
            <Popover open={searchOpen} onOpenChange={setSearchOpen}>
              <PopoverTrigger
                render={
                  <PillButton aria-label="Find on the chart" className="h-6 px-2 text-[11.5px]">
                    <SearchIcon />
                    Find
                  </PillButton>
                }
              />
              <PopoverContent align="start" className="w-80 p-0">
                <Command>
                  <CommandInput placeholder={cards === null ? 'Find a task' : `Find a task or ${unit?.one ?? 'card'}`} />
                  <CommandList>
                    <CommandEmpty>Nothing on this chart matches.</CommandEmpty>
                    {cards !== null && unit !== null && (
                      <CommandGroup heading={capital(unit.many)}>
                        {cards.ids.map((id) => (
                          <CommandItem key={id} value={`c:${id}`} keywords={[cards.titleOf.get(id) ?? id]} onSelect={onSearchPick}>
                            <span className="truncate">{cards.titleOf.get(id)}</span>
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    )}
                    <CommandGroup heading="Tasks">
                      {findable.map((id) => {
                        const task = chart.tasks.get(id);
                        if (task === undefined) return null;
                        return (
                          <CommandItem
                            key={id}
                            value={`t:${id}`}
                            keywords={[task.title, id, task.key ?? '', task.milestoneTitle]}
                            onSelect={onSearchPick}
                          >
                            <StatusGlyph status={task.status} className="size-3.5" />
                            <span className="min-w-0 flex-1 truncate">{task.title}</span>
                            {task.key && <span className="text-muted-foreground font-mono text-[10.5px]">{task.key}</span>}
                          </CommandItem>
                        );
                      })}
                    </CommandGroup>
                  </CommandList>
                </Command>
              </PopoverContent>
            </Popover>
            {PRESETS.map((preset) => {
              const count = preset.ids(chart).filter((id) => findableSet.has(id)).length;
              const pressed = active?.kind === 'preset' && active.id === preset.id;
              return (
                <PillButton
                  key={preset.id}
                  aria-pressed={pressed}
                  // A pressed preset stays clickable even once it empties, so it can be let go.
                  disabled={count === 0 && !pressed}
                  className={cn(
                    'h-6 px-2 text-[11.5px]',
                    pressed && 'bg-surface-selected text-foreground border-border-strong'
                  )}
                  onClick={() => (pressed ? clear() : showPreset(preset.id))}
                >
                  {preset.label}
                  <span className="text-muted-foreground tabular-nums">{count}</span>
                </PillButton>
              );
            })}
          </>
        )}
        <div className="flex-1" />
        <span className="text-muted-foreground font-book truncate text-[12px] tabular-nums">{summary}</span>
        {empty === null && (cards === null || parentWord !== null) && (
          <Popover>
            <PopoverTrigger
              render={
                <Button variant="ghost" size="xs" aria-label="Display">
                  <SlidersHorizontalIcon />
                  Display
                </Button>
              }
            />
            <PopoverContent align="end" className="flex w-60 flex-col gap-2.5 p-3">
              {cards === null && (
                <>
                  <Switch
                    label="Hide landed tasks"
                    checked={prefs.hideLanded}
                    onCheckedChange={(checked) => updatePrefs({ hideLanded: checked })}
                  />
                  <Switch
                    label="Show unlinked tasks"
                    checked={prefs.showUnlinked}
                    onCheckedChange={(checked) => updatePrefs({ showUnlinked: checked })}
                  />
                </>
              )}
              <Switch
                label={`Box by ${boxWord ?? 'parent'}`}
                checked={prefs.grouped}
                onCheckedChange={(checked) => updatePrefs({ grouped: checked })}
              />
            </PopoverContent>
          </Popover>
        )}
        {empty === null && (
          <IconButton
            label={prefs.inspector ? 'Hide the inspector' : 'Show the inspector'}
            active={prefs.inspector}
            aria-pressed={prefs.inspector}
            onClick={() => updatePrefs({ inspector: !prefs.inspector })}
          >
            <PanelRightIcon />
          </IconButton>
        )}
        <Button variant="secondary" size="xs" onClick={copy}>
          {copied ? 'Copied' : 'Copy as Mermaid'}
        </Button>
      </div>
      {empty !== null ? (
        <Empty className="m-auto">{empty}</Empty>
      ) : (
        <div className="flex min-h-0 flex-1 border-t border-(--border-subtle)">
          {tooLarge ? (
            <div className="m-auto flex max-w-sm flex-col items-center gap-2 text-center">
              <Empty>
                {drawn.length} tasks is over the chart's {TASK_DRAW_CAP}.
              </Empty>
              <Button size="xs" variant="secondary" onClick={() => onLevel('milestone')}>
                Milestones level
              </Button>
            </div>
          ) : nothingDrawn ? (
            <div className="m-auto flex flex-col items-center gap-2">
              <Empty>Nothing open.</Empty>
              <div className="flex gap-1.5">
                <Button size="xs" variant="secondary" onClick={() => updatePrefs({ hideLanded: false })}>
                  Show landed tasks
                </Button>
                {!prefs.showUnlinked && chart.unlinkedOpen.length > 0 && (
                  <Button size="xs" variant="ghost" onClick={() => updatePrefs({ showUnlinked: true })}>
                    Show unlinked tasks
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <ChartCanvas
              viewport={viewport}
              layout={shown}
              message={layoutError ?? (spec !== null && shown === null ? 'Laying out the chart…' : null)}
              edges={canvasEdges}
              renderNode={(box) => renderNode(box.id)}
              renderBand={(group) =>
                group.id.startsWith('group:') ? renderDispatch?.(group.id.slice('group:'.length)) : null
              }
              nodeTrace={highlight.node}
              onBackgroundClick={clear}
              onKeyDown={onKeyDown}
              onFit={fitAll}
              legend={
                cards === null ? (
                  <TasksLegend chart={chart} drawn={drawn} />
                ) : (
                  unit !== null && <CardsLegend attention={attentionEdges} unit={unit} />
                )
              }
              ariaLabel={cards === null ? 'Task dependencies' : `${capital(unit?.one ?? 'card')} map`}
            />
          )}
          <div role="status" className="sr-only">
            {status}
          </div>
          {prefs.inspector && (
            <aside
              ref={asideRef}
              aria-label="Inspector"
              className="w-72 shrink-0 overflow-y-auto border-l border-(--border-subtle)"
            >
              {inspector}
            </aside>
          )}
        </div>
      )}
    </div>
  );
}
