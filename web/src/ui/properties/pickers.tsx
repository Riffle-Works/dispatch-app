// The property pickers: each is a `PropertyMenu` with its options, its glyphs
// and its trigger. Each takes its options as a prop and falls back to what the
// store has today (data.ts), so it works now and takes the core's records
// (people, labels, cycles) when they land without a change here.
import {
  BotIcon,
  BoxIcon,
  ChartNoAxesColumnIcon,
  CircleUserRoundIcon,
  DiamondIcon,
  IterationCwIcon,
  TagIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';

import { labelColor } from '@/components/colors';
import { PriorityGlyph, StatusGlyph } from '@/components/task-glyphs';

import { Avatar, AvatarFallback, AvatarImage } from '../avatar';
import { cn } from '../lib/utils';
import { useLabelOptions, useMilestoneOptions, usePeopleOptions, useProjectOptions } from './data';
import { PROPERTY_KEYS } from './keycaps';
import {
  NONE,
  estimateName,
  estimateOptions,
  initials,
  isAgent,
  personName,
  priorityName,
  priorityOptions,
  statusName,
  statusOptions,
  toggle,
  type EstimateScale,
  type PropertyOption,
} from './model';
import { PropertyMenu, PropertyTrigger, type TriggerVariant } from './property-menu';

/** What every picker takes besides its value. */
export interface PickerProps {
  variant?: TriggerVariant;
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  className?: string;
  align?: 'start' | 'center' | 'end';
}

const menuProps = ({ open, onOpenChange, align }: PickerProps) => ({ open, onOpenChange, align });
const triggerProps = ({ variant, disabled, className }: PickerProps) => ({ variant, disabled, className });

/** A colour dot: labels, projects. */
export function Dot({ color, className }: { color?: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('size-2 shrink-0 rounded-full', className)}
      style={{ backgroundColor: color ?? 'var(--muted-foreground)' }}
    />
  );
}

/** A 16px avatar: a picture when there is one, else initials; an agent gets
 * the bot mark; nobody gets the dashed circle. */
export function PersonAvatar({ address, image, className }: { address?: string | null; image?: string; className?: string }) {
  if (!address) return <CircleUserRoundIcon aria-hidden className={cn('text-muted-foreground size-4', className)} strokeWidth={1.5} />;
  return (
    <Avatar className={cn('size-4', className)} aria-hidden>
      {image && <AvatarImage src={image} alt="" />}
      <AvatarFallback
        className="text-[8px] font-semibold text-white"
        style={{ backgroundColor: isAgent(address) ? 'var(--muted-foreground)' : labelColor(personName(address)) }}
      >
        {isAgent(address) ? <BotIcon className="size-2.5" /> : initials(personName(address))}
      </AvatarFallback>
    </Avatar>
  );
}

// ---------------------------------------------------------------- status

export function StatusPicker({
  value,
  onChange,
  statuses,
  options,
  ...p
}: PickerProps & {
  value: string;
  onChange: (status: string) => void;
  /** The project's statuses (D2 adds colours and order); the default workflow if absent. */
  statuses?: readonly string[];
  options?: PropertyOption[];
}) {
  return (
    <PropertyMenu
      placeholder="Change status…"
      keys={PROPERTY_KEYS.status}
      options={options ?? statusOptions(statuses)}
      value={value}
      onSelect={onChange}
      icon={(o) => <StatusGlyph status={o.value} />}
      trigger={<PropertyTrigger {...triggerProps(p)} icon={<StatusGlyph status={value} />} label={statusName(value)} />}
      {...menuProps(p)}
    />
  );
}

// ---------------------------------------------------------------- priority

export function PriorityPicker({
  value,
  onChange,
  ...p
}: PickerProps & { value?: string | null; onChange: (priority: string) => void }) {
  const v = value || 'none';
  return (
    <PropertyMenu
      placeholder="Set priority to…"
      keys={PROPERTY_KEYS.priority}
      options={priorityOptions()}
      value={v}
      onSelect={onChange}
      icon={(o) => <PriorityGlyph priority={o.value} />}
      trigger={
        <PropertyTrigger
          {...triggerProps(p)}
          icon={<PriorityGlyph priority={v} />}
          label={p.variant === 'chip' && v === 'none' ? 'Priority' : priorityName(v)}
          muted={v === 'none'}
        />
      }
      {...menuProps(p)}
    />
  );
}

// ---------------------------------------------------------------- assignee

export function AssigneePicker({
  value,
  onChange,
  people,
  me,
  images,
  ...p
}: PickerProps & {
  value?: string | null;
  /** `null` unassigns. */
  onChange: (assignee: string | null) => void;
  /** The people directory (C1); everyone tasks name, if absent. */
  people?: PropertyOption[];
  /** The viewer's address: listed first. */
  me?: string;
  /** Avatar pictures by address. */
  images?: Record<string, string>;
}) {
  const fallback = usePeopleOptions(me);
  const v = value && value !== 'none' ? value : NONE;
  const list = people ?? fallback;
  const options: PropertyOption[] = [
    { value: NONE, label: 'No assignee', shortcut: '0' },
    ...list.map((o) => (o.value === me ? { ...o, detail: 'You' } : o)),
  ];
  const name = list.find((o) => o.value === v)?.label ?? (v ? personName(v) : '');
  return (
    <PropertyMenu
      placeholder="Assign to…"
      keys={PROPERTY_KEYS.assignee}
      options={options}
      value={v}
      onSelect={(x) => onChange(x || null)}
      icon={(o) => <PersonAvatar address={o.value || null} image={images?.[o.value]} />}
      trigger={
        <PropertyTrigger
          {...triggerProps(p)}
          icon={<PersonAvatar address={v || null} image={images?.[v]} />}
          label={v ? name : p.variant === 'chip' ? 'Assignee' : 'No assignee'}
          muted={!v}
        />
      }
      {...menuProps(p)}
    />
  );
}

// ---------------------------------------------------------------- labels

export function LabelPicker({
  values,
  onChange,
  labels,
  onCreate,
  dots = false,
  ...p
}: PickerProps & {
  values: readonly string[];
  onChange: (labels: string[]) => void;
  /** Several labels read as their dots alone, named in the hover. */
  dots?: boolean;
  /** The label registry (D1); every label in use, if absent. */
  labels?: PropertyOption[];
  /** Make a label from the search. Without it, a new name is just added. */
  onCreate?: (name: string) => void;
}) {
  const fallback = useLabelOptions();
  const list = labels ?? fallback;
  // Labels on the issue that the list doesn't know yet still show, checked.
  const options: PropertyOption[] = [
    ...list,
    ...values.filter((v) => !list.some((o) => o.value === v)).map((v) => ({ value: v, label: v })),
  ];
  const color = (v: string) => options.find((o) => o.value === v)?.color;
  let label: ReactNode = p.variant === 'chip' ? 'Labels' : 'No labels';
  if (values.length === 1) label = values[0];
  else if (values.length > 1) label = p.variant === 'row' ? values.join(', ') : `${values.length} labels`;
  return (
    <PropertyMenu
      placeholder="Change labels…"
      keys={PROPERTY_KEYS.labels}
      options={options}
      values={values}
      onSelect={(v) => onChange(toggle(values, v))}
      icon={(o) => <Dot color={o.color} />}
      create={{
        label: 'Create label',
        onCreate: (name) => (onCreate ? onCreate(name) : onChange([...values, name])),
      }}
      trigger={
        <PropertyTrigger
          {...triggerProps(p)}
          icon={
            values.length ? (
              <span className="flex shrink-0 -space-x-0.5">
                {values.slice(0, 3).map((v) => (
                  <Dot key={v} color={color(v)} className="ring-background ring-1" />
                ))}
              </span>
            ) : (
              <TagIcon />
            )
          }
          label={dots && values.length > 1 ? <span className="sr-only">{values.join(', ')}</span> : label}
          title={dots && values.length > 1 ? values.join(', ') : undefined}
          muted={!values.length}
        />
      }
      {...menuProps(p)}
    />
  );
}

// ---------------------------------------------------------------- estimate

export function EstimatePicker({
  value,
  onChange,
  scale = 'fibonacci',
  bare = false,
  ...p
}: PickerProps & {
  value?: number | null;
  onChange: (points: number | null) => void;
  scale?: EstimateScale;
  /** The number alone. */
  bare?: boolean;
}) {
  const v = value == null ? NONE : String(value);
  return (
    <PropertyMenu
      placeholder="Set estimate to…"
      keys={PROPERTY_KEYS.estimate}
      options={estimateOptions(scale)}
      value={v}
      onSelect={(x) => onChange(x === NONE ? null : Number(x))}
      icon={() => <ChartNoAxesColumnIcon />}
      trigger={
        <PropertyTrigger
          {...triggerProps(p)}
          icon={bare ? undefined : <ChartNoAxesColumnIcon />}
          title={bare ? estimateName(value, scale) : undefined}
          label={bare ? value : value == null && p.variant === 'chip' ? 'Estimate' : estimateName(value, scale)}
          muted={value == null}
        />
      }
      {...menuProps(p)}
    />
  );
}

// ---------------------------------------------------------------- project, milestone, cycle

/** A single-select over records (projects, milestones, cycles) with a "No …" row. */
function RecordPicker({
  value,
  onChange,
  options,
  none,
  noun,
  placeholder,
  keys,
  glyph,
  empty,
  ...p
}: PickerProps & {
  value?: string | null;
  onChange: (v: string | null) => void;
  options: PropertyOption[];
  none?: string;
  noun: string;
  placeholder: string;
  keys: string;
  glyph: (o?: PropertyOption) => ReactNode;
  empty: string;
}) {
  const v = value || NONE;
  const current = options.find((o) => o.value === v);
  const list = none ? [{ value: NONE, label: none, shortcut: '0' }, ...options] : options;
  return (
    <PropertyMenu
      placeholder={placeholder}
      keys={keys}
      options={list}
      value={v}
      onSelect={(x) => onChange(x || null)}
      icon={(o) => glyph(o.value ? o : undefined)}
      empty={empty}
      trigger={
        <PropertyTrigger
          {...triggerProps(p)}
          icon={glyph(current)}
          label={v ? (current?.label ?? v) : p.variant === 'chip' ? noun : (none ?? noun)}
          muted={!v}
        />
      }
      {...menuProps(p)}
    />
  );
}

export function ProjectPicker({
  value,
  onChange,
  projects,
  allowNone = false,
  ...p
}: PickerProps & {
  value?: string | null;
  onChange: (project: string | null) => void;
  projects?: PropertyOption[];
  /** Offer "No project" (Linear issues may have none; Dispatch tasks always do). */
  allowNone?: boolean;
}) {
  const fallback = useProjectOptions();
  return (
    <RecordPicker
      {...p}
      value={value}
      onChange={onChange}
      options={projects ?? fallback}
      none={allowNone ? 'No project' : undefined}
      noun="Project"
      placeholder="Move to project…"
      keys={PROPERTY_KEYS.project}
      empty="No projects"
      glyph={(o) => <BoxIcon className={o ? undefined : 'text-muted-foreground'} style={o?.color ? { color: o.color } : undefined} />}
    />
  );
}

export function MilestonePicker({
  value,
  onChange,
  milestones,
  project,
  ...p
}: PickerProps & {
  value?: string | null;
  onChange: (milestone: string | null) => void;
  milestones?: PropertyOption[];
  /** Limits the fallback list to this project's milestones. */
  project?: string;
}) {
  const fallback = useMilestoneOptions(project);
  return (
    <RecordPicker
      {...p}
      value={value}
      onChange={onChange}
      options={milestones ?? fallback}
      none="No milestone"
      noun="Milestone"
      placeholder="Set milestone…"
      keys={PROPERTY_KEYS.milestone}
      empty="This project has no milestones"
      glyph={() => <DiamondIcon />}
    />
  );
}

/** Cycles come from the core's cycles (H1); until then there are none to pick.
 * Pass options grouped `Current` / `Upcoming` / `Previous`, with the dates as `detail`. */
export function CyclePicker({
  value,
  onChange,
  cycles = [],
  ...p
}: PickerProps & {
  value?: string | null;
  onChange: (cycle: string | null) => void;
  cycles?: PropertyOption[];
}) {
  return (
    <RecordPicker
      {...p}
      value={value}
      onChange={onChange}
      options={cycles}
      none="No cycle"
      noun="Cycle"
      placeholder="Move to cycle…"
      keys={PROPERTY_KEYS.cycle}
      empty="No cycles yet"
      glyph={() => <IterationCwIcon />}
    />
  );
}
