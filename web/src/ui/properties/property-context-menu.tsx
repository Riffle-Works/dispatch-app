// The right-click menu of an issue (a list row, a board card, a selection):
// one submenu per property, each with its keycap, as Linear's. Sections are
// built with the `…Section` helpers below from the same option lists the
// pickers use, so a row's menu and its pickers can't disagree.
import { CheckIcon, ChartNoAxesColumnIcon, DiamondIcon, IterationCwIcon } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';

import { PriorityGlyph, StatusGlyph } from '@/components/task-glyphs';

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from '../context-menu';
import { Keycaps, PROPERTY_KEYS } from './keycaps';
import {
  NONE,
  estimateOptions,
  priorityOptions,
  statusOptions,
  toggle,
  type EstimateScale,
  type PropertyOption,
} from './model';
import { Dot, PersonAvatar } from './pickers';

export interface PropertySection {
  /** "Status", "Assignee"… */
  label: string;
  /** The submenu row's mark. */
  icon: ReactNode;
  keys?: string;
  options: readonly PropertyOption[];
  /** Single-select: the current value. */
  value?: string | null;
  /** Multi-select (labels): the current values; picking toggles and keeps the menu open. */
  values?: readonly string[];
  onSelect: (value: string) => void;
  glyph?: (option: PropertyOption) => ReactNode;
}

export function PropertyContextMenu({
  sections,
  children,
  actions,
  disabled,
}: {
  sections: (PropertySection | false | null | undefined)[];
  /** What is right-clicked: one element (a row). */
  children: ReactElement;
  /** Items after the properties (Copy ID, Open, Delete): `ContextMenuItem`s. */
  actions?: ReactNode;
  disabled?: boolean;
}) {
  const list = sections.filter(Boolean) as PropertySection[];
  return (
    <ContextMenu disabled={disabled}>
      <ContextMenuTrigger render={children} />
      <ContextMenuContent className="min-w-48">
        {list.map((s) => (
          <ContextMenuSub key={s.label}>
            <ContextMenuSubTrigger>
              {s.icon}
              <span className="flex-1">{s.label}</span>
              {s.keys && <Keycaps keys={s.keys} className="mr-1" />}
            </ContextMenuSubTrigger>
            <ContextMenuSubContent className="max-h-80 min-w-48">
              {s.options.map((o) => {
                const on = s.values ? s.values.includes(o.value) : (s.value ?? NONE) === o.value;
                return (
                  <ContextMenuItem
                    key={o.value}
                    disabled={o.disabled}
                    closeOnClick={!s.values}
                    onClick={() => s.onSelect(o.value)}
                  >
                    {s.glyph?.(o)}
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {on && <CheckIcon aria-label="Selected" className="text-foreground! size-3.5" />}
                    {o.shortcut && <span className="text-muted-foreground w-3 text-right text-[11px] tabular-nums">{o.shortcut}</span>}
                  </ContextMenuItem>
                );
              })}
            </ContextMenuSubContent>
          </ContextMenuSub>
        ))}
        {actions && list.length > 0 && <ContextMenuSeparator />}
        {actions}
      </ContextMenuContent>
    </ContextMenu>
  );
}

// ---------------------------------------------------------------- sections

export const statusSection = (value: string, onChange: (s: string) => void, statuses?: readonly string[]): PropertySection => ({
  label: 'Status',
  icon: <StatusGlyph status={value} />,
  keys: PROPERTY_KEYS.status,
  options: statusOptions(statuses),
  value,
  onSelect: onChange,
  glyph: (o) => <StatusGlyph status={o.value} />,
});

export const prioritySection = (value: string | null | undefined, onChange: (p: string) => void): PropertySection => ({
  label: 'Priority',
  icon: <PriorityGlyph priority={value || 'none'} />,
  keys: PROPERTY_KEYS.priority,
  options: priorityOptions(),
  value: value || 'none',
  onSelect: onChange,
  glyph: (o) => <PriorityGlyph priority={o.value} />,
});

export const assigneeSection = (
  value: string | null | undefined,
  onChange: (a: string | null) => void,
  people: readonly PropertyOption[]
): PropertySection => ({
  label: 'Assignee',
  icon: <PersonAvatar address={value && value !== 'none' ? value : null} />,
  keys: PROPERTY_KEYS.assignee,
  options: [{ value: NONE, label: 'No assignee', shortcut: '0' }, ...people],
  value: value && value !== 'none' ? value : NONE,
  onSelect: (v) => onChange(v || null),
  glyph: (o) => <PersonAvatar address={o.value || null} />,
});

export const labelsSection = (
  values: readonly string[],
  onChange: (l: string[]) => void,
  labels: readonly PropertyOption[]
): PropertySection => ({
  label: 'Labels',
  icon: <Dot color={labels.find((l) => l.value === values[0])?.color} />,
  keys: PROPERTY_KEYS.labels,
  options: labels,
  values,
  onSelect: (v) => onChange(toggle(values, v)),
  glyph: (o) => <Dot color={o.color} />,
});

export const estimateSection = (
  value: number | null | undefined,
  onChange: (n: number | null) => void,
  scale?: EstimateScale
): PropertySection => ({
  label: 'Estimate',
  icon: <ChartNoAxesColumnIcon />,
  keys: PROPERTY_KEYS.estimate,
  options: estimateOptions(scale),
  value: value == null ? NONE : String(value),
  onSelect: (v) => onChange(v === NONE ? null : Number(v)),
});

export const recordSection = (
  label: 'Milestone' | 'Cycle' | 'Project',
  value: string | null | undefined,
  onChange: (v: string | null) => void,
  options: readonly PropertyOption[]
): PropertySection => ({
  label,
  icon: label === 'Cycle' ? <IterationCwIcon /> : <DiamondIcon />,
  keys: PROPERTY_KEYS[label === 'Cycle' ? 'cycle' : label === 'Milestone' ? 'milestone' : 'project'],
  options: label === 'Project' ? options : [{ value: NONE, label: `No ${label.toLowerCase()}`, shortcut: '0' }, ...options],
  value: value || NONE,
  onSelect: (v) => onChange(v || null),
});
