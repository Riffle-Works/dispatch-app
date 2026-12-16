// The stage every dependency chart draws on (Vadim's ChartCanvas, on the kit):
// a dotted canvas, one layer holding the routed SVG edges under absolutely
// placed DOM nodes (real buttons, so focus and keyboard work), frames, zoom
// controls and a legend. The layer is moved by `useChartViewport` with a CSS
// transform, so panning never re-renders the chart.
import { MaximizeIcon, MinusIcon, PlusIcon } from 'lucide-react';
import { type CSSProperties, type KeyboardEvent, type ReactNode, useId, useRef } from 'react';

import { IconButton } from '@/ui/ai/icon-button';
import { Kbd } from '@/ui/kbd';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/ui/tooltip';

import s from './chart.module.css';
import { type ChartLayout, CONTROLS_BAND, type PlacedBox, type PlacedGroup, type Point, roundedPath } from './chartLayout';
import type { ChartViewportApi } from './useChartViewport';

/** How a node reads while something is selected: the selection, what it waits on, what it
 * unblocks, a member of a highlighted set, or faded. */
export type NodeTrace = 'sel' | 'up' | 'down' | 'set' | 'dim';

/** An edge's colour: at rest, at rest but leading from work that needs attention (only its
 * count pill turns amber), traced up or down, inside a highlighted set, or faded. */
export type EdgeTone = 'idle' | 'attention' | 'up' | 'down' | 'set' | 'dim';

export interface CanvasEdge {
  id: string;
  points: readonly Point[];
  labelAt: Point;
  tone: EdgeTone;
  /** Dashed: the wait is already satisfied (its blocker landed). */
  dashed?: boolean;
  /** Overrides the tone's stroke width (the card levels weight by count). */
  width?: number;
  /** A count pill on the edge's longest run. */
  label?: string;
  /** Says in words what the pill counts; also the pill's accessible name. */
  hint?: string;
  /** Makes the edge (and its pill) clickable. */
  onSelect?: () => void;
}

/** The group id loose tasks are boxed under; drawn dashed, as outside the plan. */
export const NO_MILESTONE_GROUP = 'group:none';

// One arrowhead marker per line colour (a marker cannot take its path's colour in WebKit).
type MarkerKey = 'idle' | 'up' | 'down' | 'set';
const MARKER_OF: Record<EdgeTone, MarkerKey> = {
  idle: 'idle',
  attention: 'idle',
  up: 'up',
  down: 'down',
  set: 'set',
  dim: 'idle',
};
const MARKER_KEYS: readonly MarkerKey[] = ['idle', 'up', 'down', 'set'];

/** A short line in a trace colour: the legend's and the inspector's key for waits/unblocks. */
export function TraceSwatch({ dir }: { dir: 'up' | 'down' }) {
  return <span aria-hidden className={s.traceSwatch} data-dir={dir} />;
}

/** A count pill for the legend: what the numbers on card lines look like. */
export function PillSwatch({ attention = false }: { attention?: boolean }) {
  return (
    <span aria-hidden className={s.pillSwatch} data-attention={attention ? '' : undefined}>
      2
    </span>
  );
}

/** One legend entry: a swatch and its words. */
export function LegendItem({ swatch, children }: { swatch: ReactNode; children: ReactNode }) {
  return (
    <span className={s.legendItem}>
      {swatch}
      {children}
    </span>
  );
}

function ChartEdge({ edge, markerId }: { edge: CanvasEdge; markerId: (key: MarkerKey) => string }) {
  const d = roundedPath(edge.points);
  const select = edge.onSelect;
  const pillWidth = edge.label === undefined ? 0 : edge.label.length * 7 + 12;
  return (
    <g
      data-slot="graph-edge"
      data-tone={edge.tone}
      data-chart-edge=""
      className={s.edge}
      style={edge.width === undefined ? undefined : ({ '--edge-width': edge.width } as CSSProperties)}
    >
      <path
        d={d}
        className={s.edgeLine}
        strokeDasharray={edge.dashed === true ? '4 3' : undefined}
        markerEnd={`url(#${markerId(MARKER_OF[edge.tone])})`}
      />
      {select !== undefined && (
        <path
          d={d}
          className={s.edgeHit}
          onClick={(event) => {
            event.stopPropagation();
            select();
          }}
        />
      )}
      {edge.label !== undefined && (
        // An SVG pill: it sits on the routed line inside the chart's own coordinate space.
        <g
          role={select === undefined ? undefined : 'button'}
          tabIndex={select === undefined ? undefined : 0}
          aria-label={edge.hint}
          className={s.edgePill}
          data-clickable={select === undefined ? undefined : ''}
          onClick={(event) => {
            if (select === undefined) return;
            event.stopPropagation();
            select();
          }}
          onKeyDown={(event) => {
            if (select === undefined) return;
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault();
              select();
            }
          }}
        >
          {edge.hint !== undefined && <title>{edge.hint}</title>}
          <rect x={edge.labelAt.x - pillWidth / 2} y={edge.labelAt.y - 9} width={pillWidth} height={18} rx={9} />
          <text x={edge.labelAt.x} y={edge.labelAt.y + 4} textAnchor="middle">
            {edge.label}
          </text>
        </g>
      )}
    </g>
  );
}

function ZoomButton({
  label,
  keycap,
  children,
  onClick,
}: {
  label: string;
  keycap: string;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <IconButton label={label} onClick={onClick} className="size-6 rounded-[6px]">
            {children}
          </IconButton>
        }
      />
      <TooltipContent side="left">
        {label} <Kbd>{keycap}</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}

export function ChartCanvas({
  viewport,
  layout,
  message,
  edges,
  renderNode,
  renderBand,
  nodeTrace,
  onBackgroundClick,
  onKeyDown,
  onFit,
  legend,
  ariaLabel,
}: {
  viewport: ChartViewportApi;
  layout: ChartLayout | null;
  /** Shown over the stage while laying out, or when the layout failed. */
  message: string | null;
  edges: readonly CanvasEdge[];
  /** A node's body; it fills the placed box. */
  renderNode: (box: PlacedBox) => ReactNode;
  /** The controls in a group's band (a milestone's Dispatch), for groups laid out with one. */
  renderBand?: (group: PlacedGroup) => ReactNode;
  nodeTrace: (id: string) => NodeTrace | null;
  /** A plain click on the canvas itself (not a node, an edge or a control). */
  onBackgroundClick: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
  onFit: () => void;
  legend: ReactNode;
  ariaLabel: string;
}) {
  const uid = useId().replace(/:/g, '');
  const markerId = (key: MarkerKey) => `chart-arrow-${key}-${uid}`;
  const width = layout?.width ?? 0;
  const height = layout?.height ?? 0;
  // Whether the press that ends in a click began on the bare canvas: a popover that closes on
  // pointerup lets the click land on whatever was under it, which must not clear the pick.
  const pressedBare = useRef(false);
  const isBare = (target: EventTarget) =>
    (target as Element).closest('[data-chart-node],[data-chart-edge],[data-chart-ignore]') === null;
  return (
    <div
      ref={viewport.stageRef}
      data-testid="chart-stage"
      // Focusable so the chart's keys (/, Esc, 0, +, −) work after a click on the canvas.
      tabIndex={0}
      className={s.stage}
      onKeyDown={onKeyDown}
      onPointerDown={(event) => {
        pressedBare.current = isBare(event.target);
      }}
      onClick={(event) => {
        const bare = pressedBare.current;
        pressedBare.current = false;
        if (!bare || viewport.wasDrag() || !isBare(event.target)) return;
        onBackgroundClick();
      }}
    >
      <div ref={viewport.layerRef} role="group" aria-label={ariaLabel} className={s.layer} style={{ width, height }}>
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${Math.max(width, 1)} ${Math.max(height, 1)}`}
          className={s.svg}
        >
          <defs>
            {MARKER_KEYS.map((key) => (
              <marker
                key={key}
                id={markerId(key)}
                viewBox="0 0 10 10"
                refX={9}
                refY={5}
                markerWidth={key === 'idle' ? 7 : 6}
                markerHeight={key === 'idle' ? 7 : 6}
                orient="auto-start-reverse"
                className={s.marker}
                data-marker={key}
              >
                <path d="M0 0L10 5L0 10z" />
              </marker>
            ))}
          </defs>
          {layout?.groups.map((group) => (
            <g
              key={group.id}
              data-depth={group.depth}
              className={s.group}
              data-loose={group.id === NO_MILESTONE_GROUP ? '' : undefined}
            >
              <rect x={group.x} y={group.y} width={group.width} height={group.height} rx={8} />
              {!group.controls && (
                <text x={group.x + 14} y={group.y + 24}>
                  {group.label}
                </text>
              )}
            </g>
          ))}
          {edges.map((edge) => (
            <ChartEdge key={edge.id} edge={edge} markerId={markerId} />
          ))}
        </svg>
        {layout?.groups
          .filter((group) => group.controls)
          .map((group) => (
            <div
              key={group.id}
              data-chart-ignore=""
              className={s.band}
              style={{ left: group.x, top: group.y, width: group.width, height: CONTROLS_BAND }}
            >
              <span className={s.bandTitle}>{group.label}</span>
              {renderBand?.(group)}
            </div>
          ))}
        {layout !== null &&
          [...layout.nodes.values()].map((box) => (
            <div
              key={box.id}
              data-chart-node={box.id}
              data-trace={nodeTrace(box.id) ?? undefined}
              className={s.node}
              style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
            >
              {renderNode(box)}
            </div>
          ))}
      </div>
      <div data-chart-ignore="" className={s.zoom}>
        <ZoomButton label="Zoom in" keycap="+" onClick={() => viewport.zoomBy(1.35)}>
          <PlusIcon />
        </ZoomButton>
        <ZoomButton label="Zoom out" keycap="−" onClick={() => viewport.zoomBy(1 / 1.35)}>
          <MinusIcon />
        </ZoomButton>
        <ZoomButton label="Fit the whole chart" keycap="0" onClick={onFit}>
          <MaximizeIcon />
        </ZoomButton>
      </div>
      <div data-chart-ignore="" className={s.legend}>
        {legend}
        <span className={s.legendHint}>Drag to pan · scroll to zoom</span>
      </div>
      {message !== null && <div className={s.message}>{message}</div>}
    </div>
  );
}
