// Picking tasks on a list that is not the issue list (Projects, a project's
// page): the same selection, keys and floating Dispatch bar.
import { type MouseEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

import type { Task } from '@/core/store';
import { cn } from '@/lib/utils';
import { Checkbox } from '@/ui/checkbox';

import { clickIntent, EMPTY, howMany, prune, selectRange, setMany, toggle } from './selection';
import { createSelectionStore, type SelectionStore, useAnySelected, useIsSelected } from './SelectionBar';

export const uid = (t: Pick<Task, 'project' | 'id'>) => `${t.project}/${t.id}`;

export interface RowSelect {
  store: SelectionStore;
  /** A row's click: ⌘ toggles, Shift adds the range; false when it should open. */
  click: (id: string, e?: { metaKey: boolean; ctrlKey: boolean; shiftKey: boolean }) => boolean;
  /** A checkbox's click: Shift adds the range, else it toggles. */
  tick: (id: string, range: boolean) => void;
  /** The picked tasks, in the order shown. */
  selected: () => Task[];
}

/** `present`: every task that may stay picked; `order`: the shown rows' uids, top to bottom. */
export function useRowSelect(present: readonly Task[], order: readonly string[]): RowSelect {
  const [store] = useState(createSelectionStore);
  const now = useRef({ present, order });
  now.current = { present, order };
  useEffect(() => store.set(prune(store.get(), new Set(present.map(uid)))), [present, store]);
  // Esc clears it, unless a field, menu or dialog has it.
  const any = useAnySelected(store);
  useEffect(() => {
    if (!any) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest('input,textarea,[contenteditable=true],[role=dialog],[role=menu],[data-slot=popover-content]')) return;
      store.set(EMPTY);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [any, store]);
  const tick = useCallback(
    (id: string, range: boolean) =>
      store.set(range ? selectRange(store.get(), now.current.order, id) : toggle(store.get(), id)),
    [store]
  );
  const click = useCallback<RowSelect['click']>(
    (id, e) => {
      const how = e ? clickIntent(e) : 'open';
      if (how === 'open') return false;
      tick(id, how === 'range');
      return true;
    },
    [tick]
  );
  const selected = useCallback(() => now.current.present.filter((t) => store.get().ids.has(uid(t))), [store]);
  const [select] = useState<RowSelect>(() => ({ store, click, tick, selected }));
  return select;
}

/** Shift-click would select the page's text between the clicks. */
export const noShiftSelect = (e: MouseEvent<HTMLElement>) => {
  if (e.shiftKey) e.preventDefault();
};

/** A checkbox while nothing is picked: there once its row or heading is under the pointer or
 *  has the keyboard. With one ticked, every box shows. */
export const AT_REST =
  'opacity-0 transition-opacity duration-100 group-hover/row:opacity-100 group-focus-visible/row:opacity-100 group-hover/header:opacity-100 focus-within:opacity-100';

/** One row's checkbox. */
export function RowBox({ select, id }: { select: RowSelect; id: string }) {
  const on = useIsSelected(select.store, id);
  const any = useAnySelected(select.store);
  return (
    <span
      className={cn('flex size-4 shrink-0 cursor-pointer items-center justify-center', !any && AT_REST)}
      onMouseDown={noShiftSelect}
      onClick={(e) => {
        e.stopPropagation();
        select.tick(id, e.shiftKey);
      }}
    >
      <Checkbox checked={on} tabIndex={-1} aria-label="Select" />
    </span>
  );
}

/** A group's checkbox: picks every task in it, or clears them when all are. */
export function GroupBox({ select, ids, label }: { select: RowSelect; ids: readonly string[]; label: string }) {
  const state = useSyncExternalStore(select.store.subscribe, () => howMany(select.store.get(), ids));
  const any = useAnySelected(select.store);
  return (
    <span className={cn('flex size-4 shrink-0 items-center justify-center', !any && AT_REST)} onClick={(e) => e.stopPropagation()}>
      {ids.length > 0 && (
        <Checkbox
          aria-label={label}
          checked={state === 'all'}
          indeterminate={state === 'some'}
          onCheckedChange={() => select.store.set(setMany(select.store.get(), ids, state !== 'all'))}
        />
      )}
    </span>
  );
}
