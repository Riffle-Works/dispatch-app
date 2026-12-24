// The issue list's selection, held outside React state so a change re-renders
// only the rows whose checkbox flips (the rows are memo'd), plus the floating
// bar that acts on it: the count, Dispatch (with extra context), and clear.
import { XIcon } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';

import { Button } from '@/ui/button';
import { dispatchMany } from '@/views/issue/DispatchButton';
import { DispatchSplit } from '@/views/issue/DispatchSplit';
import type { TaskLike } from '@/views/issue/run-action';

import { EMPTY, type Selection } from './selection';

export interface SelectionStore {
  get: () => Selection;
  set: (next: Selection) => void;
  subscribe: (fn: () => void) => () => void;
}

/** A selection with listeners; `set` with the same object notifies no one. */
export function createSelectionStore(): SelectionStore {
  let sel = EMPTY;
  const fns = new Set<() => void>();
  return {
    get: () => sel,
    set: (next) => {
      if (next === sel) return;
      sel = next;
      for (const fn of fns) fn();
    },
    subscribe: (fn) => {
      fns.add(fn);
      return () => fns.delete(fn);
    },
  };
}

/** Whether one row is selected; re-renders only when that flips. */
export const useIsSelected = (store: SelectionStore, id: string) =>
  useSyncExternalStore(store.subscribe, () => store.get().ids.has(id));

/** Whether anything is selected; re-renders only when that flips. */
export const useAnySelected = (store: SelectionStore) => useSyncExternalStore(store.subscribe, () => store.get().ids.size > 0);

/** How many rows are selected. */
export const useSelectedCount = (store: SelectionStore) => useSyncExternalStore(store.subscribe, () => store.get().ids.size);

export function SelectionBar({ store, selected }: { store: SelectionStore; selected: () => readonly (TaskLike & { key?: string | null })[] }) {
  const count = useSelectedCount(store);
  const [busy, setBusy] = useState(false);
  if (!count) return null;
  const dispatch = async (context?: string) => {
    setBusy(true);
    try {
      await dispatchMany(selected(), context);
      store.set(EMPTY);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      role="toolbar"
      aria-label="Selection"
      className="bg-popover text-popover-foreground shadow-overlay rounded-popover absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 py-1.5 pr-1.5 pl-3"
    >
      <span className="text-[12px] font-medium tabular-nums">{count} selected</span>
      <DispatchSplit disabled={busy} onDispatch={(context) => void dispatch(context)} />
      <Button variant="ghost" size="icon-xs" aria-label="Clear selection" onClick={() => store.set(EMPTY)}>
        <XIcon />
      </Button>
    </div>
  );
}
