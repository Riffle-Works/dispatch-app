// Linear's Display menu: list or board, grouping and sub-grouping, ordering,
// sub-issues, empty groups, and which properties show.
import { ArrowDownNarrowWideIcon, ArrowUpNarrowWideIcon, ColumnsIcon, ListIcon, SlidersHorizontalIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { IconButton } from '@/ui/ai/icon-button';
import { Switch } from '@/ui/ai/switch';
import { Button } from '@/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/ui/select';
import { Separator } from '@/ui/separator';
import { Toggle } from '@/ui/toggle';
import { ToggleGroup, ToggleGroupItem } from '@/ui/toggle-group';

import {
  DEFAULT_DISPLAY,
  GROUP_FIELDS,
  GROUP_NAMES,
  ORDER_FIELDS,
  ORDER_NAMES,
  PROPERTIES,
  PROPERTY_NAMES,
  defaultDir,
  type Display,
  type GroupField,
  type OrderField,
  type SubIssues,
} from './model';

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex h-8 items-center justify-between gap-3">
      <span className="text-muted-foreground text-[12px]">{label}</span>
      {children}
    </div>
  );
}

function Pick<T extends string>({
  value,
  options,
  names,
  onChange,
  label,
}: {
  value: T;
  options: readonly T[];
  names: Record<T, string>;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as T)}>
      <SelectTrigger size="sm" aria-label={label} className="w-36">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o} value={o}>
            {names[o]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

const SUB_NAMES: Record<SubIssues, string> = { nested: 'Nested', flat: 'Flat', hidden: 'Hidden' };

export function DisplayPopover({ display, onChange }: { display: Display; onChange: (patch: Partial<Display>) => void }) {
  const d = display;
  const board = d.layout === 'board';
  const changed = JSON.stringify(d) !== JSON.stringify({ ...DEFAULT_DISPLAY, layout: d.layout });
  return (
    <Popover>
      <PopoverTrigger
        render={
          <IconButton label="Display options" title="Display" active={changed}>
            <SlidersHorizontalIcon />
          </IconButton>
        }
      />
      <PopoverContent align="end" className="w-80 p-0">
        <div className="p-2">
          <ToggleGroup
            value={[d.layout]}
            onValueChange={(v: string[]) => v[0] && onChange({ layout: v[0] as Display['layout'] })}
            className="grid w-full grid-cols-2"
            aria-label="Layout"
          >
            <ToggleGroupItem value="list" className="h-12 flex-col gap-1 text-[12px]">
              <ListIcon />
              List
            </ToggleGroupItem>
            <ToggleGroupItem value="board" className="h-12 flex-col gap-1 text-[12px]">
              <ColumnsIcon />
              Board
            </ToggleGroupItem>
          </ToggleGroup>
        </div>
        <Separator />
        <div className="px-3 py-1.5">
          <Line label={board ? 'Columns' : 'Grouping'}>
            <Pick<GroupField>
              label="Grouping"
              value={d.group}
              options={board ? GROUP_FIELDS.filter((g) => g !== 'none') : GROUP_FIELDS}
              names={GROUP_NAMES}
              onChange={(group) => onChange({ group })}
            />
          </Line>
          {d.group !== 'progress' && (
            <Line label={board ? 'Rows' : 'Sub-grouping'}>
              <Pick<GroupField>
                label="Sub-grouping"
                value={d.subGroup}
                options={GROUP_FIELDS.filter((g) => g !== d.group && g !== 'progress')}
                names={GROUP_NAMES}
                onChange={(subGroup) => onChange({ subGroup })}
              />
            </Line>
          )}
          <Line label="Ordering">
            <div className="flex items-center gap-1">
              <Pick<OrderField>
                label="Ordering"
                value={d.order}
                options={ORDER_FIELDS}
                names={ORDER_NAMES}
                onChange={(order) => onChange({ order, dir: defaultDir(order) })}
              />
              <Toggle
                size="sm"
                aria-label={d.dir === 'asc' ? 'Ascending' : 'Descending'}
                title={d.dir === 'asc' ? 'Ascending' : 'Descending'}
                pressed={d.dir === 'desc'}
                disabled={d.order === 'manual'}
                onPressedChange={(p: boolean) => onChange({ dir: p ? 'desc' : 'asc' })}
                className="size-6 min-w-6 px-0"
              >
                {d.dir === 'asc' ? <ArrowUpNarrowWideIcon /> : <ArrowDownNarrowWideIcon />}
              </Toggle>
            </div>
          </Line>
          <Line label="Sub-tasks">
            <Pick<SubIssues>
              label="Sub-tasks"
              value={d.subIssues}
              options={['nested', 'flat', 'hidden']}
              names={SUB_NAMES}
              onChange={(subIssues) => onChange({ subIssues })}
            />
          </Line>
          <div className="flex h-8 items-center">
            <Switch
              label={<span className="text-muted-foreground text-[12px]">Show empty groups</span>}
              checked={d.emptyGroups}
              onCheckedChange={(emptyGroups: boolean) => onChange({ emptyGroups })}
              className="ml-auto"
            />
          </div>
        </div>
        <Separator />
        <div className="px-3 pt-2 pb-3">
          <div className="text-muted-foreground mb-2 text-[12px]">Display properties</div>
          <div className="flex flex-wrap gap-1">
            {PROPERTIES.map((p) => {
              const on = d.properties.includes(p);
              return (
                <Toggle
                  key={p}
                  size="sm"
                  variant="outline"
                  pressed={on}
                  onPressedChange={(next: boolean) =>
                    onChange({ properties: next ? [...d.properties, p] : d.properties.filter((x) => x !== p) })
                  }
                  className="data-pressed:bg-surface-active data-pressed:text-foreground h-6 px-2 text-[11px]"
                >
                  {PROPERTY_NAMES[p]}
                </Toggle>
              );
            })}
          </div>
        </div>
        {changed && (
          <>
            <Separator />
            <div className="flex justify-end p-2">
              <Button variant="ghost" size="xs" onClick={() => onChange({ ...DEFAULT_DISPLAY, layout: d.layout })}>
                Reset to default
              </Button>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
