// The one menu every property picker is: a popover holding a command list
// with a search field, Linear's "Change status…" menu. Single-select picks and
// closes; multi-select toggles and stays open. While the search is empty a
// digit picks the option numbered with it. Typing filters by label and
// keywords; a `create` row offers to make what was typed (a new label).
import { CheckIcon, PlusIcon } from 'lucide-react';
import { useMemo, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';

import { Button } from '../button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '../command';
import { cn } from '../lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from '../popover';
import { Keycaps } from './keycaps';
import { byShortcut, matches, type PropertyOption } from './model';

export interface PropertyMenuProps {
  /** The search field's placeholder: "Change status…". */
  placeholder: string;
  options: readonly PropertyOption[];
  /** Single-select: the chosen value. */
  value?: string | null;
  /** Multi-select: the chosen values. Setting this makes the menu multi-select. */
  values?: readonly string[];
  onSelect: (value: string) => void;
  /** The leading mark of a row (a status glyph, an avatar, a colour dot). */
  icon?: (option: PropertyOption) => ReactNode;
  /** The element that opens it (a `PropertyTrigger`). */
  trigger: ReactElement;
  /** The shortcut that opens it, printed in the search field. */
  keys?: string;
  /** Offer "Create '<query>'" when nothing matches exactly. */
  create?: { label: string; onCreate: (name: string) => void };
  /** Shown when there are no options at all (no cycles yet). */
  empty?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  align?: 'start' | 'center' | 'end';
  /** Rows computed from the search, shown first and unfiltered (a typed date). */
  suggest?: (query: string) => PropertyOption[];
  /** Content under the list (the date picker's calendar). */
  footer?: ReactNode;
  className?: string;
}

/** A row's value for cmdk, which needs a non-empty, unique string. */
const rowKey = (o: PropertyOption) => `v:${o.group ?? ''}:${o.value}`;

export function PropertyMenu({
  placeholder,
  options,
  value,
  values,
  onSelect,
  icon,
  trigger,
  keys,
  create,
  empty = 'No results',
  open: openProp,
  onOpenChange,
  align = 'start',
  suggest,
  footer,
  className,
}: PropertyMenuProps) {
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const [query, setQuery] = useState('');
  const multiple = values !== undefined;
  const setOpen = (o: boolean) => {
    if (!o) setQuery('');
    setOpenState(o);
    onOpenChange?.(o);
  };
  const isOn = (v: string) => (multiple ? values.includes(v) : (value ?? '') === v);

  const shown = useMemo(
    () => [...(suggest?.(query) ?? []), ...options.filter((o) => matches(o, query))],
    [options, query, suggest]
  );
  // Grouped in first-seen order; options without a group lead.
  const groups = useMemo(() => {
    const by = new Map<string, PropertyOption[]>();
    for (const o of shown) {
      const g = o.group ?? '';
      by.set(g, [...(by.get(g) ?? []), o]);
    }
    return [...by];
  }, [shown]);
  const q = query.trim();
  // The menu opens with the current value highlighted, as Linear's does.
  const current = multiple ? undefined : options.find((o) => o.value === (value ?? ''));
  const canCreate = !!create && !!q && !options.some((o) => o.label.toLowerCase() === q.toLowerCase());

  const pick = (v: string) => {
    onSelect(v);
    if (!multiple) setOpen(false);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (query || e.metaKey || e.ctrlKey || e.altKey || !/^\d$/.test(e.key)) return;
    const o = byShortcut(options, e.key);
    if (!o) return;
    e.preventDefault();
    pick(o.value);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger} />
      <PopoverContent align={align} sideOffset={4} className={cn('w-64 p-0', className)}>
        <Command shouldFilter={false} loop onKeyDown={onKeyDown} defaultValue={current && rowKey(current)}>
          <CommandInput
            value={query}
            onValueChange={setQuery}
            placeholder={placeholder}
            className="h-9 outline-none!"
            hint={keys ? <Keycaps keys={keys} /> : undefined}
          />
          <CommandList className="max-h-[320px] p-1">
            {!canCreate && <CommandEmpty className="py-5 text-[12px]">{options.length ? 'No results' : empty}</CommandEmpty>}
            {!q && options.every((o) => !o.value) && options.length > 0 && (
              <div className="text-muted-foreground font-book px-2 pt-1 pb-1.5 text-[12px]">{empty}</div>
            )}
            {groups.map(([group, opts], gi) => (
              <CommandGroup
                key={group || gi}
                heading={group || undefined}
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-1.5 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px]"
              >
                {opts.map((o) => (
                  <CommandItem
                    key={`${o.group ?? ''}:${o.value}`}
                    value={rowKey(o)}
                    disabled={o.disabled}
                    onSelect={() => pick(o.value)}
                    data-checked={isOn(o.value) || undefined}
                    className="group/item h-8 gap-2 px-2"
                  >
                    {multiple && <CheckSquare on={isOn(o.value)} />}
                    {icon?.(o)}
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {o.detail && <span className="text-muted-foreground shrink-0 text-[11px] tabular-nums">{o.detail}</span>}
                    {!multiple && isOn(o.value) && <CheckIcon aria-hidden className="text-foreground! size-3.5" />}
                    {o.shortcut && !q && <span className="text-muted-foreground w-3 shrink-0 text-right text-[11px] tabular-nums">{o.shortcut}</span>}
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
            {canCreate && (
              <>
                {shown.length > 0 && <CommandSeparator />}
                <CommandItem value="create" onSelect={() => (create.onCreate(q), setQuery(''))} className="h-8 gap-2 px-2">
                  <PlusIcon aria-hidden />
                  <span className="min-w-0 flex-1 truncate">
                    {create.label} <span className="text-foreground">“{q}”</span>
                  </span>
                </CommandItem>
              </>
            )}
          </CommandList>
          {footer}
        </Command>
      </PopoverContent>
    </Popover>
  );
}

/** A multi-select row's box: drawn, not a control (the row is the control). */
function CheckSquare({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        'border-border-chip flex size-3.5 shrink-0 items-center justify-center rounded-[4px] border-[0.5px] transition-colors',
        on ? 'bg-primary border-primary text-primary-foreground' : 'opacity-0 group-data-[selected=true]/item:opacity-100'
      )}
    >
      {on && <CheckIcon className="text-primary-foreground! size-2.5" strokeWidth={3} />}
    </span>
  );
}

export type TriggerVariant = 'chip' | 'row' | 'icon';

/** What opens a picker, in three sizes: `chip` (24px pill, the compose dialog
 * and bulk bar), `row` (a full-width quiet row, the issue page's rail),
 * `icon` (the mark alone, a list row's cell). */
export function PropertyTrigger({
  variant = 'chip',
  icon,
  label,
  muted,
  className,
  ...props
}: Omit<React.ComponentProps<typeof Button>, 'children' | 'variant' | 'size'> & {
  variant?: TriggerVariant;
  icon?: ReactNode;
  label: ReactNode;
  /** The value is empty ("No priority"): quieter text. */
  muted?: boolean;
}) {
  const aria = typeof label === 'string' ? label : undefined;
  if (variant === 'icon')
    return (
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={aria}
        title={aria}
        className={cn('rounded-control hover:bg-surface-hover size-6', className)}
        {...props}
      >
        {icon}
      </Button>
    );
  if (variant === 'row')
    return (
      <Button
        variant="ghost"
        size="sm"
        className={cn(
          'hover:bg-surface-hover data-popup-open:bg-surface-hover h-7 w-full min-w-0 justify-start gap-2 px-1.5 text-[13px] font-normal',
          muted ? 'text-muted-foreground' : 'text-foreground hover:text-foreground',
          className
        )}
        {...props}
      >
        {icon}
        <span className="min-w-0 truncate">{label}</span>
      </Button>
    );
  return (
    <Button
      variant="secondary"
      size="xs"
      className={cn(
        'data-popup-open:bg-surface-active h-6 max-w-56 gap-1.5 px-2 text-[12px] font-normal',
        muted && 'text-muted-foreground',
        className
      )}
      {...props}
    >
      {icon}
      <span className="min-w-0 truncate">{label}</span>
    </Button>
  );
}
