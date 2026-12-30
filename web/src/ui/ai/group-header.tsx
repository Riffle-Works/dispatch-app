import { ChevronDownIcon, PlusIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { WORK, type WorkState } from '@/components/work-state';
import { cn } from '../lib/utils';
import { IconButton } from './icon-button';

export type GroupHeaderProps = {
  /** One of the four states that have a colour: the bar takes its tint, its ink and its glyph.
   *  Every other group is plain. */
  state?: WorkState;
  /** 14px status glyph, epic swatch or milestone target; `state` brings its own. */
  icon?: ReactNode;
  /** 12px/500. */
  name: ReactNode;
  /** 12px/450, after the name. */
  count?: number;
  /** Collapsed state; the chevron rotates and `onToggle` flips it. */
  collapsed?: boolean;
  onToggle?: () => void;
  /** Right-aligned; defaults to a `+` `IconButton` when `onAdd` is given. */
  actions?: ReactNode;
  onAdd?: () => void;
  /** Accessible name for the default `+`; defaults to "New". */
  addLabel?: string;
  /** Pin under the page header while the group scrolls. */
  sticky?: boolean;
  className?: string;
};

/** The 28px heading over a run of `ListRow`s, the same on every screen: a collapse chevron,
 * a glyph, the name, its count, and what it can do on the right. Only a `WorkState` tints it,
 * so a colour always means the same thing. */
export function GroupHeader({
  state,
  icon,
  name,
  count,
  collapsed = false,
  onToggle,
  actions,
  onAdd,
  addLabel = 'New',
  sticky = false,
  className,
}: GroupHeaderProps) {
  const work = state && WORK[state];
  return (
    <div
      data-slot="group-header"
      data-collapsed={collapsed || undefined}
      className={cn(
        'group/header flex h-7 shrink-0 items-center gap-2 rounded-control px-2 text-[12px] font-medium',
        work ? work.band : 'text-(--text-secondary)',
        sticky && 'sticky top-0 z-10',
        className
      )}
    >
      {onToggle !== undefined && (
        <button
          type="button"
          aria-label={collapsed ? 'Expand group' : 'Collapse group'}
          aria-expanded={!collapsed}
          onClick={onToggle}
          className={cn('flex size-4 shrink-0 items-center justify-center rounded-[4px]', !work && 'text-muted-foreground')}
        >
          <ChevronDownIcon
            aria-hidden
            className={cn(
              'size-3 transition-transform duration-100',
              collapsed && '-rotate-90'
            )}
          />
        </button>
      )}
      {(work || icon !== undefined) && (
        <span
          data-slot="group-header-icon"
          className="flex size-3.5 shrink-0 items-center justify-center [&_svg]:size-3.5"
        >
          {work ? <work.icon aria-hidden /> : icon}
        </span>
      )}
      <span
        data-slot="group-header-name"
        className="min-w-0 truncate"
      >
        {name}
      </span>
      {count !== undefined && (
        <span
          data-slot="group-header-count"
          className={cn('font-book shrink-0 tabular-nums', !work && 'text-muted-foreground')}
        >
          {count}
        </span>
      )}
      <span className="flex-1" />
      <span className="flex shrink-0 items-center gap-1">
        {actions}
        {onAdd !== undefined && (
          <IconButton label={addLabel} onClick={onAdd}>
            <PlusIcon aria-hidden />
          </IconButton>
        )}
      </span>
    </div>
  );
}
