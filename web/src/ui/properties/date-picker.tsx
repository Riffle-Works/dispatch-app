// The date picker: Linear's "Set due date…" menu. Type a date (`fri`, `3d`,
// `dec 20`) and the top row is it; or pick a quick date; or a day on the
// month below. Values are the core's `YYYY-MM-DD`, local time.
import { CalendarIcon, CalendarX2Icon, ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';

import { Button } from '../button';
import { cn } from '../lib/utils';
import { PROPERTY_KEYS } from './keycaps';
import { dayName, dueQuickPicks, dueState, fromIsoDay, isoDay, monthGrid, NONE, parseDay, type PropertyOption } from './model';
import type { PickerProps } from './pickers';
import { PropertyMenu, PropertyTrigger } from './property-menu';

const MONTH = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const WEEK = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

export function DatePicker({
  value,
  onChange,
  noun = 'Due date',
  keys = PROPERTY_KEYS.dueDate,
  deadline = true,
  today: todayProp,
  ...p
}: PickerProps & {
  value?: string | null;
  /** `null` clears it. */
  onChange: (day: string | null) => void;
  /** "Due date", "Start date", "Target date". */
  noun?: string;
  keys?: string;
  /** A deadline turns red when past and amber when near; a start date does not. */
  deadline?: boolean;
  /** For tests and screenshots. */
  today?: Date;
}) {
  const today = useMemo(() => todayProp ?? new Date(), [todayProp]);
  const [openState, setOpenState] = useState(false);
  const open = p.open ?? openState;
  const setOpen = (o: boolean) => {
    setOpenState(o);
    p.onOpenChange?.(o);
  };
  const v = value || NONE;
  const state = deadline ? dueState(v, today) : null;

  const options: PropertyOption[] = useMemo(
    () => [
      ...dueQuickPicks(today).map((q) => {
        const name = dayName(q.day, today);
        return { value: q.day, label: q.label, detail: name === q.label ? undefined : name, group: 'Quick' };
      }),
      ...(v ? [{ value: NONE, label: `Remove ${noun.toLowerCase()}` }] : []),
    ],
    [today, v, noun]
  );
  const suggest = useCallback(
    (q: string): PropertyOption[] => {
      const day = parseDay(q, today);
      return day ? [{ value: day, label: dayName(day, today), detail: day, group: 'Typed' }] : [];
    },
    [today]
  );

  return (
    <PropertyMenu
      placeholder="Try: fri, 3d, dec 20…"
      keys={keys}
      options={options}
      suggest={suggest}
      value={v}
      onSelect={(d) => onChange(d || null)}
      icon={(o) => (o.value ? <CalendarIcon /> : <CalendarX2Icon />)}
      open={open}
      onOpenChange={setOpen}
      align={p.align}
      className="w-[248px]"
      footer={
        <Month
          value={v}
          today={today}
          onPick={(d) => {
            onChange(d);
            setOpen(false);
          }}
        />
      }
      trigger={
        <PropertyTrigger
          variant={p.variant}
          disabled={p.disabled}
          className={cn(state === 'overdue' && 'text-red!', p.className)}
          icon={<CalendarIcon className={cn(state === 'overdue' && 'text-red!', state === 'soon' && 'text-status-progress!')} />}
          label={v ? dayName(v, today) : p.variant === 'chip' ? noun : `No ${noun.toLowerCase()}`}
          muted={!v}
        />
      }
    />
  );
}

/** A month of days, Monday first, with the chosen day filled and today ringed. */
function Month({ value, today, onPick }: { value: string; today: Date; onPick: (day: string) => void }) {
  const start = fromIsoDay(value) ?? today;
  const [cursor, setCursor] = useState({ y: start.getFullYear(), m: start.getMonth() });
  const weeks = monthGrid(cursor.y, cursor.m);
  const step = (n: number) => setCursor(({ y, m }) => ({ y: y + Math.floor((m + n) / 12), m: (((m + n) % 12) + 12) % 12 }));
  const todayIso = isoDay(today);
  return (
    <div className="shadow-hairline-top px-2 pt-1.5 pb-2" data-slot="date-month">
      <div className="flex h-7 items-center justify-between">
        <span className="pl-1 text-[12px] font-medium">{MONTH.format(new Date(cursor.y, cursor.m, 1))}</span>
        <span className="flex">
          <Button variant="ghost" size="icon-xs" aria-label="Previous month" onClick={() => step(-1)}>
            <ChevronLeftIcon />
          </Button>
          <Button variant="ghost" size="icon-xs" aria-label="Next month" onClick={() => step(1)}>
            <ChevronRightIcon />
          </Button>
        </span>
      </div>
      <div role="grid" className="grid grid-cols-7 gap-y-0.5 text-center">
        {WEEK.map((w) => (
          <span key={w} className="text-muted-foreground py-1 text-[10px] font-medium">
            {w}
          </span>
        ))}
        {weeks.flat().map((d) => {
          const iso = isoDay(d);
          const on = iso === value;
          return (
            <Button
              key={iso}
              variant="ghost"
              size="xs"
              aria-label={d.toDateString()}
              aria-pressed={on}
              onClick={() => onPick(iso)}
              className={cn(
                'mx-auto h-7 w-7 rounded-control px-0 text-[12px] font-normal tabular-nums hover:bg-surface-hover',
                d.getMonth() !== cursor.m ? 'text-muted-foreground/50' : 'text-foreground hover:text-foreground',
                iso === todayIso && !on && 'ring-border-chip ring-1 ring-inset',
                on && 'bg-primary text-primary-foreground hover:bg-primary hover:text-primary-foreground'
              )}
            >
              {d.getDate()}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
